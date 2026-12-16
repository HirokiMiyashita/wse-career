import { ORPCError } from "@orpc/server";
import { z } from "zod";
import type { AiBlock } from "@/lib/domain/ai";
import { today } from "@/lib/domain/calc";
import { PEOPLE, WORKSTREAMS } from "@/lib/domain/constants";
import { ensureLiveGoal, optionFromDraft, optionSummary, type OptionKey } from "@/lib/domain/plan-generator";
import { consult, draftOptions, type ChatTurn } from "@/server/ai/claude";
import { loadAiData, type AiData } from "@/server/ai/context";
import { getArtist, getBenchmarks, getProject, getTemplate } from "@/server/repo";
import type { Context } from "../context";
import { employeeProcedure } from "../base";
import { optionDraftSchema } from "./option-draft";

/**
 * AI 企画相談。社内データ（キャリアプラン・企画・判断待ち・ナレッジ）を渡して Claude に答えさせる。
 * 進め方の案は、組み立て方だけを AI が決め、日付・予算・転換率はコードで計算する。
 * AI がデータを書き換えることはない。反映は、人が画面のボタンを押したときだけ。
 */

const KEYS: OptionKey[] = ["A", "B", "C"];

async function planOptions(sb: Context["supabase"], data: AiData, projectId: string, request: string, history: ChatTurn[]): Promise<AiBlock[]> {
  // 一覧から頼まれたときなど、詳細が入っていない企画は読み直す
  const full = data.project?.id === projectId ? data : await loadAiData(sb, { projectId });
  const { project: p, artist, bm } = full;
  if (!p || !artist) return [{ type: "text", text: "進め方の案を出す企画を開いてから、もう一度お試しください。" }];
  if (p.phase >= 2) return [{ type: "text", text: `「${p.title}」はすでに共同承認に進んでいます。計画の変更は「変更を記録」から行ってください。` }];
  ensureLiveGoal(p, artist);
  const now = today();
  const [tpl, r] = await Promise.all([getTemplate(sb), draftOptions({ data: full.text, projectId: p.id, title: p.title, request, history })]);
  const fan = artist.plan.pillars.find((x) => x.id === "fan")?.kpis[0];
  return [
    { type: "text", text: r.intro },
    {
      type: "options",
      projectId: p.id,
      options: r.options.map((draft, i) => {
        const o = optionFromDraft(KEYS[i], draft, p, artist, now, bm);
        const s = optionSummary(o, p, now, tpl);
        return {
          key: o.key,
          title: o.title,
          singles: o.singles,
          release: o.release,
          releaseName: o.releaseName,
          show: o.show,
          showName: o.showName,
          weeks: s.weeks,
          total: s.total,
          required: s.required,
          listenersTarget: o.listenersTarget,
          goalShare: fan?.target ? Math.round((o.listenersTarget / fan.target) * 100) : 0,
          reason: draft.reason,
          risk: draft.risk,
          facts: o.risk,
          draft,
        };
      }),
    },
    { type: "note", text: `組み立て方と理由は AI、日付・予算・転換率はテンプレート「${tpl.name}」と社内の目安からの計算です。選んだ案は下書きとして企画に入り、共同承認で確定します。` },
  ];
}

export const aiRouter = {
  ask: employeeProcedure
    .input(
      z.object({
        question: z.string().trim().min(1).max(2000),
        artistId: z.string().optional(),
        projectId: z.string().optional(),
        /** 「進め方の案」のボタンから。どの企画の案かが決まっている */
        planFor: z.string().optional(),
        history: z.array(z.object({ role: z.enum(["user", "ai"]), text: z.string().max(8000) })).max(12).default([]),
      }),
    )
    .handler(async ({ input, context }): Promise<{ blocks: AiBlock[] }> => {
      const sb = context.supabase;
      const data = await loadAiData(sb, input.planFor ? { projectId: input.planFor } : { artistId: input.artistId, projectId: input.projectId, mentioned: [...input.history.filter((h) => h.role === "user").map((h) => h.text), input.question].join("\n") });
      if (input.planFor) return { blocks: await planOptions(sb, data, input.planFor, input.question, input.history) };

      const screen = data.project ? `企画「${data.project.title}」（id: ${data.project.id}）` : data.artist ? `${data.artist.name} のキャリアプラン（id: ${data.artist.id}）` : "全体";
      const r = await consult({ data: data.text, screen, question: input.question, history: input.history });
      if (data.projects.some((p) => p.id === r.planProjectId)) return { blocks: await planOptions(sb, data, r.planProjectId, input.question, input.history) };

      const blocks: AiBlock[] = r.answer.filter((x) => x.trim()).map((text) => ({ type: "text", text }));
      if (r.points.length) blocks.push({ type: "list", items: r.points });
      const target = data.artists.find((a) => a.id === r.ideasArtistId) ?? data.artist;
      if (r.ideas.length && target) {
        const pillars = target.plan.pillars;
        blocks.push({
          type: "ideas",
          artistId: target.id,
          step: Math.min(Math.max(0, Math.round(r.ideasStep)), target.plan.steps.length - 1),
          ideas: r.ideas.map((x) => {
            const keys = [...new Set(x.pillars)].filter((k) => pillars.some((p) => p.id === k));
            return { title: x.title, reason: x.reason, pillars: keys, pillarNames: keys.map((k) => pillars.find((p) => p.id === k)!.name) };
          }),
        });
      }
      if (r.sources.length) blocks.push({ type: "note", text: `参考にしたデータ：${r.sources.join("、")}` });
      if (!blocks.length) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "AIの回答を読み取れませんでした。もう一度試してください" });
      return { blocks };
    }),

  /** 採用前のプレビュー（日程・担当・予算・注意点）。計算だけで、AI は使わない */
  preview: employeeProcedure
    .input(z.object({ projectId: z.string(), option: z.enum(["A", "B", "C"]), draft: optionDraftSchema }))
    .handler(async ({ input, context }): Promise<{ blocks: AiBlock[] }> => {
      const now = today();
      const p = await getProject(context.supabase, input.projectId);
      const [artist, bm, tpl] = await Promise.all([getArtist(context.supabase, p.artistId), getBenchmarks(context.supabase), getTemplate(context.supabase)]);
      ensureLiveGoal(p, artist);
      const o = optionFromDraft(input.option, input.draft, p, artist, now, bm);
      const s = optionSummary(o, p, now, tpl);
      const kinds: Record<string, string> = { ws: "WS", artist: "本人", ext: "外部", joint: "共同", tbd: "未指定" };
      const byKind: Record<string, number> = {};
      s.plan.tasks.forEach((t) => {
        const k = PEOPLE[t.exec]?.kind ?? "artist";
        byKind[k] = (byKind[k] ?? 0) + 1;
      });
      const warnings = ["担当（ステータスを管理する従業員）は、反映後にタスク画面で割り当ててください"];
      if (p.tasks.length) warnings.unshift(`いまの計画（タスク${p.tasks.length}件・日程・予算）は、この案に置き換わります`);
      if (s.plan.tasks.some((t) => t.scope === "個別協議")) warnings.push("ライブ物販はWSの標準業務外のため「個別協議」にしました");
      if (s.plan.tasks.some((t) => t.exec === "dist")) warnings.push("外部流通の提携先が未確定のため、配信登録の実行は「提携先 未確定」です");
      if (s.weeks && s.weeks < bm.announceWeeksMin) warnings.push(`告知期間が${s.weeks}週と、社内の目安（${bm.announceWeeksMin}〜${bm.announceWeeksMax}週）より短めです`);
      if (o.overdue) warnings.unshift(o.overdue);
      warnings.push(...s.plan.issues);
      return {
        blocks: [
          { type: "text", text: `案${o.key}を、テンプレート「${tpl.name}」で日程・担当・予算・タスクに展開しました（下書き）。` },
          {
            type: "preview",
            projectId: input.projectId,
            option: o.key,
            draft: input.draft,
            title: o.title,
            milestones: s.plan.milestones,
            taskCount: s.taskCount,
            byWorkstream: WORKSTREAMS.map((w) => ({ name: w.name, count: s.plan.tasks.filter((t) => t.ws === w.key).length })),
            byPerson: Object.entries(kinds).map(([k, label]) => ({ label, count: byKind[k] ?? 0 })),
            total: s.total,
            warnings,
          },
        ],
      };
    }),
};
