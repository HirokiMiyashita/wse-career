import { ORPCError } from "@orpc/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, today } from "@/lib/domain/calc";
import { defaultCarry, NEXT_PLAN_REF, PLAN_REF, switchPlan } from "@/lib/domain/plan-period";
import { applyPatch } from "@/lib/domain/schedule";
import { addChangeCostToBudget } from "./projects";
import { getArtist, getDeal, saveDeal, getApproval, listApprovals, listProjects, mutateArtist, mutateProject, updateApproval, withdrawPlanApprovals } from "@/server/repo";
import { authedProcedure } from "../base";

/**
 * 次のプランに切り替える。途中で失敗しても、もう一度承認すれば続きからやり直せるように、
 * 企画を先に移し、最後にプランを入れ替える（入れ替わるまで plan.next は残る）
 */
async function applyNextPlan(sb: SupabaseClient, artistId: string) {
  const { plan } = await getArtist(sb, artistId);
  const next = plan.next;
  if (!next) return;
  const mine = (await listProjects(sb)).filter((p) => p.artistId === artistId);
  for (const p of mine.filter((x) => !x.pastPlan)) {
    await mutateProject(sb, p.id, (x) => {
      if (x.phase >= 5) x.pastPlan = next.id;
      else x.step = Math.min(next.carry[x.id] ?? defaultCarry(x, next.steps, today()), next.steps.length - 1);
    });
  }
  const closed = mine.filter((p) => p.pastPlan === next.id || (!p.pastPlan && p.phase >= 5)).map((p) => ({ id: p.id, title: p.title, step: p.step }));
  await mutateArtist(sb, artistId, (a) => switchPlan(a, closed, today(), addDays(today(), 90)));
  // 前のプランの見直しの合意が残っていれば、もう要らない
  await withdrawPlanApprovals(sb, artistId, PLAN_REF);
}

export const approvalsRouter = {
  list: authedProcedure.handler(({ context }) => listApprovals(context.supabase)),

  /** WS の承認／本人の確認を切り替える。両方そろうと確定し、元の変更・タスク・企画・プランに反映 */
  toggle: authedProcedure
    .input(z.object({ id: z.string(), who: z.enum(["ws", "artist"]) }))
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const { data: me } = await sb.from("members").select("kind, artist_id, status").eq("id", context.user.id).maybeSingle();
      if (!me || me.status === "disabled") throw new ORPCError("FORBIDDEN", { message: "メンバーではありません" });
      const a = await getApproval(sb, input.id);

      if (a.kind === "plan" && a.ref === NEXT_PLAN_REF && !(await getArtist(sb, a.artistId)).plan.next) throw new ORPCError("BAD_REQUEST", { message: "すでに次のプランに切り替わっているため、取り消せません" });

      // アーティスト本人：自分の判断待ちに「本人として承認」だけできる。
      // アーティストには DB の書き込み権限がないため、確認したうえで管理用クライアントで記録・反映する
      let writer = sb;
      let next: { ws: boolean; artist: boolean };
      if (me.kind === "artist") {
        if (input.who !== "artist" || a.artistId !== me.artist_id) throw new ORPCError("FORBIDDEN", { message: "本人として承認できるのは、自分の判断待ちだけです" });
        if (a.artist) return { confirmed: a.ws && a.artist };
        writer = createAdminClient();
        await updateApproval(writer, a.id, { artist: true, artistVia: "app" });
        next = { ws: a.ws, artist: true };
      } else {
        const value = !a[input.who];
        await updateApproval(sb, a.id, input.who === "ws" ? { ws: value } : { artist: value, artistVia: "ws" });
        next = { ws: a.ws, artist: a.artist, [input.who]: value };
      }
      const confirmed = next.ws && next.artist;
      if (!confirmed) return { confirmed };

      if (a.kind === "plan" && a.ref === NEXT_PLAN_REF) {
        await applyNextPlan(writer, a.artistId);
      } else if (a.kind === "plan") {
        await mutateArtist(writer, a.artistId, (artist) => {
          const pl = artist.plan;
          pl.status = "確定";
          const revision = pl.reviews.some((r) => r.kind === "キャリアプラン策定");
          pl.reviews.unshift({
            date: today(),
            kind: revision ? "プランの見直しの合意" : "キャリアプラン策定",
            participants: `${artist.name}・WS`,
            summary: revision ? "見直した目指す姿・柱・ステップを本人と確認し、合意した。" : "目指す姿・柱・ステップを本人と確認し、合意した。",
            decisions: [`${pl.horizon}に目指す姿：${pl.vision}`, `最初のステップ（${pl.steps[0].label}）：${pl.steps[0].text}`],
            nextActions: [revision ? "見直したステップに合わせて企画を確認する" : "最初の企画の計画を作る"],
          });
          pl.nextReview = addDays(today(), 90);
        });
      }
      if (a.kind === "deal") {
        // 案件の受諾がそろったら「実施」へ
        const d = await getDeal(writer, a.ref);
        if (d.stage <= 3) await saveDeal(writer, { ...d, stage: 4 });
      }
      if (a.projectId) {
        await mutateProject(writer, a.projectId, (p) => {
          if (a.kind === "project") {
            // 企画の共同承認：実行中に進め、企画書の承認タスクを完了にする
            if (p.phase === 2) p.phase = 3;
            p.tasks.forEach((t) => {
              if (t.ws === "plan" && t.status !== "完了") t.status = "完了";
            });
            if (p.planSource) p.planSource = p.planSource.replace("（共同承認前の下書き）", "（共同承認済み）");
          }
          const change = p.changes.find((c) => c.id === a.ref);
          if (change) {
            change.status = "承認済み";
            // 費用がかかる変更は予算に足す。目標・前提の変更は反映する
            addChangeCostToBudget(p, change);
            if (change.goalsPatch) {
              p.goals = change.goalsPatch.goals;
              p.model = change.goalsPatch.model;
            }
            // 日程の変更：承認がそろった時点で反映する
            if (change.patch) {
              const after = applyPatch(p, change.patch);
              p.tasks = after.tasks;
              p.milestones = after.milestones;
            }
          }
          const task = p.tasks.find((t) => t.id === a.ref);
          if (task && task.status === "確認待ち") task.status = "完了";
          // この判断を着手条件にしていた保留中のタスクを再開
          p.tasks.forEach((t) => {
            if (t.status === "保留" && a.ref && t.trigger?.includes(a.ref)) t.status = "未着手";
          });
        });
      }
      return { confirmed };
    }),
};
