import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { addDays, fmt, isImportantChange, today, setKpiNow } from "@/lib/domain/calc";
import { effectText, projectEffects } from "@/lib/domain/chartmetric";
import { isMoneyKpi } from "@/lib/domain/money";
import type { Change, Goal, Project } from "@/lib/domain/types";
import { loadTrends } from "@/server/metrics";
import { applyPatch, assessSchedule, findMilestone } from "@/lib/domain/schedule";
import { buildOptions, ensureLiveGoal, generatePlan, optionFromDraft, projectShape, type OptionKey } from "@/lib/domain/plan-generator";
import { getBenchmarks, getTemplate, getArtist, getProject, insertApproval, insertKnowledge, insertProject, listProjects, mutateArtist, mutateProject, newId } from "@/server/repo";
import { readBreakdown } from "@/server/ai/claude";
import { authedProcedure, employeeProcedure } from "../base";
import { optionDraftSchema } from "./option-draft";

const pillarKey = z.enum(["work", "live", "fan", "base"]);
const LIVE_TYPES = ["ワンマン", "ツアー", "対バン・イベント", "企画ライブ"];

const nextChangeId = (p: Project) => `CH-${String(p.changes.length + 1).padStart(3, "0")}`;

/** 費用がかかる変更を予算に足す（費目「変更」） */
export function addChangeCostToBudget(p: Project, c: Change) {
  if (c.cost > 0 && !p.budget.some((b) => b.item.startsWith(`${c.id} `))) p.budget.push({ category: "変更", item: `${c.id} ${c.title}`, plan: c.cost, committed: 0, paid: 0 });
}

/** 共同承認のあとの変更を記録する（権限内なら調整済み、重要なら判断待ち） */
function recordChange(p: Project, x: Omit<Change, "id" | "date" | "by" | "status">) {
  const c: Change = { ...x, id: nextChangeId(p), date: today(), by: "WS", status: x.judgement === "重要" ? "判断待ち" : "調整済み" };
  p.changes.unshift(c);
  return c;
}

const goalSchema = z.object({ id: z.string(), label: z.string().min(1), now: z.number().nullable(), target: z.number(), unit: z.string(), due: z.string(), basis: z.string(), pillar: pillarKey.nullable() });
const modelSchema = z.object({
  listeners: z.number(),
  conv: z.number(),
  capacity: z.number(),
  price: z.number(),
  merchRate: z.number(),
  merchSpend: z.number(),
  plays: z.number(),
  perPlay: z.number(),
  record: z.number().optional(),
});

export const projectsRouter = {
  list: authedProcedure.handler(({ context }) => listProjects(context.supabase)),

  get: authedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
    const project = await getProject(context.supabase, input.id);
    return { project, artist: await getArtist(context.supabase, project.artistId) };
  }),

  /** キャリアプランのステップから企画を作成（協議中の下書き） */
  create: authedProcedure
    .input(
      z.object({
        artistId: z.string(),
        step: z.number().int().min(0),
        pillars: z.array(pillarKey).min(1),
        types: z.array(z.string()),
        title: z.string(),
        goals: z.array(z.object({ label: z.string(), now: z.number(), target: z.number(), unit: z.string(), pillar: pillarKey })),
        ideaId: z.string().optional(),
        /** 振り返りを終えた前の企画。活かすことを、この企画の位置づけに残す */
        previousId: z.string().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const artist = await getArtist(sb, input.artistId);
      const step = artist.plan.steps[input.step] ?? artist.plan.steps[0];
      const id = newId("P");
      const previous = input.previousId ? await getProject(sb, input.previousId) : null;
      const lessons = previous?.artistId === artist.id ? (previous.review?.next ?? []) : [];
      const goals: Goal[] = input.goals.map((g, i) => ({ id: `G${i + 1}`, label: g.label, now: g.now, target: g.target, unit: g.unit, due: "未定", basis: "新規企画で設定", pillar: g.pillar }));
      const hasLive = input.types.some((t) => LIVE_TYPES.includes(t));
      if (hasLive) goals.push({ id: `G${goals.length + 1}`, label: "ライブ単体の収支", now: null, target: 0, unit: "円以上", due: "未定", basis: "チケット＋物販 − 会場・制作・物販原価", pillar: "base" });
      const listeners = goals.find((g) => g.pillar === "fan");
      const live = goals.find((g) => g.pillar === "live" && g.unit === "人");
      await insertProject(sb, {
        id,
        artistId: artist.id,
        title: input.title || `${step.label}の新しい企画`,
        types: input.types.length ? input.types : ["未定"],
        linked: "",
        phase: 1,
        period: "未定",
        purpose: input.pillars.map((k) => artist.plan.pillars.find((p) => p.id === k)?.goal ?? "").filter(Boolean),
        goals,
        model: { listeners: listeners?.target ?? 0, conv: 1, capacity: live?.target ?? 0, price: 3500, merchRate: 30, merchSpend: 3000, plays: 0, perPlay: 0.4 },
        milestones: [],
        tasks: [],
        budget: [],
        changes: [],
        planSource: null,
        step: input.step,
        pillars: input.pillars,
        why: `${step.label}のステップ「${step.text}」のための企画。${previous && lessons.length ? `「${previous.title}」の振り返りから活かすこと：${lessons.join("／")}` : ""}`,
      });
      if (input.ideaId) {
        await mutateArtist(sb, artist.id, (a) => {
          a.plan.ideas = a.plan.ideas.filter((x) => x.id !== input.ideaId);
        });
      }
      return { id };
    }),

  updateTask: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        taskId: z.string(),
        patch: z
          .object({
            title: z.string(),
            status: z.enum(["未着手", "進行中", "確認待ち", "完了", "保留"]),
            assignee: z.uuid().nullable(),
            exec: z.string(),
            approver: z.string(),
            start: z.string(),
            due: z.string(),
            trigger: z.string(),
            doneWhen: z.string(),
            affects: z.string(),
            onChange: z.string(),
          })
          .partial(),
      }),
    )
    .handler(async ({ input, context }) => {
      // 担当に割り当てられるのは従業員だけ
      if (input.patch.assignee) {
        const { data: m } = await context.supabase.from("members").select("kind, status").eq("id", input.patch.assignee).maybeSingle();
        if (!m || m.kind !== "employee" || m.status === "disabled") throw new ORPCError("BAD_REQUEST", { message: "担当に割り当てられるのは従業員だけです" });
      }
      const r = await mutateProject(context.supabase, input.projectId, (p) => {
        const task = p.tasks.find((t) => t.id === input.taskId);
        if (!task) throw new ORPCError("NOT_FOUND", { message: "タスクが見つかりません" });
        Object.assign(task, input.patch);
        return { task, artistId: p.artistId };
      });
      // 承認者に本人が入っているタスクを「確認待ち」にしたら、判断待ちに上げる（本人用ページにも出る）
      const t = r.task;
      if (input.patch.status === "確認待ち" && (t.approver === "artist" || t.approver === "joint")) {
        const { data: open } = await context.supabase.from("approvals").select("id").eq("project_id", input.projectId).eq("ref", t.id).or("ws.eq.false,artist.eq.false").limit(1);
        if (!open?.length) {
          await insertApproval(context.supabase, {
            id: newId("A"),
            kind: "task",
            projectId: input.projectId,
            artistId: r.artistId,
            ref: t.id,
            title: `${t.title}（完了の確認）`,
            reason: t.doneWhen ? `完了条件：${t.doneWhen}` : "タスクの完了を確認",
            due: t.due > today() ? t.due : addDays(today(), 3),
            // 承認者が本人だけのときは、WSの承認は不要
            ws: t.approver === "artist",
            artist: false,
          });
        }
      }
      return t;
    }),

  /** タスクを追加（共同承認のあとは「変更」に記録） */
  addTask: authedProcedure
    .input(z.object({ projectId: z.string(), ws: z.enum(["plan", "audio", "visual", "dist", "promo", "live"]), title: z.string().min(1), start: z.string(), due: z.string(), exec: z.string(), approver: z.string() }))
    .handler(({ input, context }) =>
      mutateProject(context.supabase, input.projectId, (p) => {
        const n = p.tasks.reduce((m, t) => Math.max(m, Number(t.id.replace(/\D/g, "")) || 0), 0) + 1;
        const id = `T${String(n).padStart(2, "0")}`;
        p.tasks.push({ id, ws: input.ws, title: input.title, exec: input.exec, approver: input.approver, start: input.start, due: input.due < input.start ? input.start : input.due, status: "未着手", goals: [], lever: null, assignee: null });
        if (p.phase >= 3) recordChange(p, { title: `タスクの追加：${input.title}`, type: "追加", areas: ["日程"], cost: 0, days: 0, judgement: "権限内", memo: "担当者の権限内で追加" });
        return { id };
      }),
    ),

  /** タスクを削除（つながりからも外す。共同承認のあとは「変更」に記録） */
  removeTask: authedProcedure.input(z.object({ projectId: z.string(), taskId: z.string() })).handler(({ input, context }) =>
    mutateProject(context.supabase, input.projectId, (p) => {
      const t = p.tasks.find((x) => x.id === input.taskId);
      if (!t) throw new ORPCError("NOT_FOUND", { message: "タスクが見つかりません" });
      if (t.fixed) throw new ORPCError("BAD_REQUEST", { message: "固定のタスクは削除できません。先に固定を外してください" });
      p.tasks = p.tasks.filter((x) => x.id !== t.id).map((x) => (x.deps?.includes(t.id) ? { ...x, deps: x.deps.filter((d) => d !== t.id) } : x));
      if (p.phase >= 3) recordChange(p, { title: `タスクの削除：${t.title}`, type: "中止", areas: ["日程"], cost: 0, days: 0, judgement: "権限内", memo: "担当者の権限内で削除" });
      return { ok: true };
    }),
  ),

  /** 予算の行を編集・追加・削除。共同承認のあとは「予算」の金額は変更として扱う（発注済み・支払済みはいつでも） */
  updateBudget: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        index: z.number().int().optional(),
        patch: z.object({ category: z.string(), item: z.string(), plan: z.number().nullable(), committed: z.number().nullable(), paid: z.number().nullable() }).partial(),
        remove: z.boolean().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const r = await mutateProject(sb, input.projectId, (p) => {
        const approved = p.phase >= 3;
        if (input.index === undefined) {
          if (approved) throw new ORPCError("BAD_REQUEST", { message: "共同承認のあとに費用を足すときは「変更を記録」から記録してください（承認されると予算に入ります）" });
          p.budget.push({ category: input.patch.category ?? "その他", item: input.patch.item ?? "新しい項目", plan: input.patch.plan ?? 0, committed: 0, paid: 0 });
          return { change: null };
        }
        const b = p.budget[input.index];
        if (!b) throw new ORPCError("NOT_FOUND", { message: "予算の行が見つかりません" });
        if (input.remove) {
          if (approved) throw new ORPCError("BAD_REQUEST", { message: "共同承認のあとは予算の行を削除できません" });
          p.budget.splice(input.index, 1);
          return { change: null };
        }
        const { plan, ...rest } = input.patch;
        Object.assign(b, rest);
        if (plan !== undefined && plan !== b.plan) {
          if (!approved) b.plan = plan;
          else {
            // 承認済み予算の増減は「変更」として扱う（予算を超えるなら判断待ち）
            const diff = (plan ?? 0) - (b.plan ?? 0);
            const important = isImportantChange(p, { areas: ["費用"], cost: diff, days: 0 });
            const c = recordChange(p, { title: `予算の変更：${b.category}・${b.item}`, type: "予算", areas: ["費用"], cost: diff, days: 0, judgement: important ? "重要" : "権限内", memo: important ? "承認済み予算を超えるため本人＋WSでの判断待ち" : "承認済み予算の範囲で調整" });
            if (!important) b.plan = plan;
            else c.memo += `（${b.item}：${b.plan ?? 0} → ${plan ?? 0}）`;
            return { change: important ? c : null, artistId: p.artistId };
          }
        }
        return { change: null };
      });
      if (r.change && "artistId" in r) {
        await insertApproval(sb, { id: newId("A"), kind: "change", projectId: input.projectId, artistId: r.artistId as string, ref: r.change.id, title: r.change.title, reason: "承認済み予算を超える", due: addDays(today(), 5), ws: false, artist: false });
      }
      return { pending: !!r.change };
    }),

  /** 予算の行の明細書・請求書を AI で読み取り、内訳の案を返す（保存はしない。画面で確認してから saveBreakdown） */
  readBreakdown: employeeProcedure
    .input(z.object({ projectId: z.string(), index: z.number().int(), file: z.instanceof(File) }))
    .handler(async ({ input, context }) => {
      const p = await getProject(context.supabase, input.projectId);
      const b = p?.budget[input.index];
      if (!b) throw new ORPCError("NOT_FOUND", { message: "予算の行が見つかりません" });
      const draft = await readBreakdown(input.file, b);
      return { ...draft, source: input.file.name };
    }),

  /** 予算の行の内訳を保存・削除。振り返りのための記録なので、企画の段階に関係なく変更できる（予算の金額は変えない） */
  saveBreakdown: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        index: z.number().int(),
        breakdown: z
          .object({
            items: z.array(z.object({ label: z.string().min(1, "内容を入れてください"), vendor: z.string(), amount: z.number(), note: z.string() })),
            issuer: z.string(),
            total: z.number().nullable(),
            source: z.string(),
          })
          .nullable(),
      }),
    )
    .handler(({ input, context }) =>
      mutateProject(context.supabase, input.projectId, (p) => {
        const b = p.budget[input.index];
        if (!b) throw new ORPCError("NOT_FOUND", { message: "予算の行が見つかりません" });
        if (!input.breakdown || !input.breakdown.items.length) delete b.breakdown;
        else b.breakdown = { ...input.breakdown, recordedAt: today() };
        return { ok: true };
      }),
    ),

  /** 企画の目標と収支の前提を編集。共同承認のあとは方針の変更として判断待ちにし、承認で反映 */
  updateGoals: authedProcedure
    .input(z.object({ projectId: z.string(), goals: z.array(goalSchema), model: modelSchema }))
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const r = await mutateProject(sb, input.projectId, (p) => {
        if (p.phase < 3) {
          p.goals = input.goals;
          p.model = input.model;
          return { change: null, artistId: p.artistId };
        }
        const c = recordChange(p, { title: "目標・収支の前提の変更", type: "方針", areas: ["方針"], cost: 0, days: 0, judgement: "重要", memo: "共同承認した目標を変えるため本人＋WSでの判断待ち" });
        c.goalsPatch = { goals: input.goals, model: input.model };
        return { change: c, artistId: p.artistId };
      });
      if (r.change) await insertApproval(sb, { id: newId("A"), kind: "change", projectId: input.projectId, artistId: r.artistId, ref: r.change.id, title: "目標・収支の前提の変更", reason: "共同承認した目標を変えるため", due: addDays(today(), 5), ws: false, artist: false });
      return { pending: !!r.change };
    }),

  /** 変更を記録。重要な変更は判断待ちに追加 */
  createChange: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        title: z.string().min(1),
        type: z.string(),
        areas: z.array(z.string()),
        cost: z.number(),
        days: z.number(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const r = await mutateProject(sb, input.projectId, (p) => {
        const important = isImportantChange(p, input);
        const id = nextChangeId(p);
        p.changes.unshift({
          id,
          date: today(),
          title: input.title,
          type: input.type,
          areas: input.areas,
          cost: input.cost,
          days: input.days,
          judgement: important ? "重要" : "権限内",
          status: important ? "判断待ち" : "調整済み",
          by: "WS",
          memo: important ? "本人＋WSでの判断待ち" : "担当者の権限内で調整",
        });
        if (!important) addChangeCostToBudget(p, p.changes[0]);
        return { id, important, artistId: p.artistId };
      });
      if (r.important) {
        await insertApproval(sb, {
          id: newId("A"),
          kind: "change",
          projectId: input.projectId,
          artistId: r.artistId,
          ref: r.id,
          title: input.title,
          reason: "重要な変更（自動判定）",
          due: addDays(today(), 5),
          ws: false,
          artist: false,
        });
      }
      return { id: r.id, important: r.important };
    }),

  /**
   * 日程を動かす（スケジュールのドラッグ）。
   * 共同承認の前：そのまま反映（下書きなので記録しない）
   * 共同承認のあと：重要でなければ反映して変更として記録、重要なら反映せずに判断待ちへ（承認で反映）
   */
  moveSchedule: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        tasks: z.array(z.object({ id: z.string(), start: z.string(), due: z.string() })),
        milestones: z.array(z.object({ id: z.string(), date: z.string() })),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const patch = { tasks: input.tasks, milestones: input.milestones };
      if (!patch.tasks.length && !patch.milestones.length) throw new ORPCError("BAD_REQUEST", { message: "変更がありません" });
      const r = await mutateProject(sb, input.projectId, (p) => {
        const a = assessSchedule(p, patch);
        if (!a.lines.length) return { result: "none" as const, a, p };
        const recordable = p.phase >= 3;
        if (!a.important || !recordable) {
          const after = applyPatch(p, patch);
          p.tasks = after.tasks;
          p.milestones = after.milestones;
        }
        if (!recordable) return { result: "applied" as const, a, p };
        const id = nextChangeId(p);
        const first = a.lines[0].split("：")[0];
        p.changes.unshift({
          id,
          date: today(),
          title: `日程の変更：${first}${a.lines.length > 1 ? ` ほか${a.lines.length - 1}件` : ""}`,
          type: "日程",
          areas: a.important ? ["主な予定", "日程"] : ["日程"],
          cost: 0,
          days: 0,
          judgement: a.important ? "重要" : "権限内",
          status: a.important ? "判断待ち" : "調整済み",
          by: "WS",
          memo: [...a.lines, ...a.reasons.map((x) => `重要：${x}`)].join("／"),
          patch: a.important ? patch : undefined,
        });
        return { result: a.important ? ("pending" as const) : ("recorded" as const), a, p, changeId: id };
      });
      if (r.result === "pending" && r.changeId) {
        await insertApproval(sb, {
          id: newId("A"),
          kind: "change",
          projectId: r.p.id,
          artistId: r.p.artistId,
          ref: r.changeId,
          title: `日程の変更：${r.a.lines[0]}${r.a.lines.length > 1 ? ` ほか${r.a.lines.length - 1}件` : ""}`,
          reason: r.a.reasons.join("／"),
          due: addDays(today(), 5),
          ws: false,
          artist: false,
        });
      }
      return { result: r.result, reasons: r.a.reasons, warnings: r.a.warnings, lines: r.a.lines };
    }),

  /** 固定（動かさない）の切り替え：タスクまたは主な予定 */
  setFixed: authedProcedure
    .input(z.object({ projectId: z.string(), taskId: z.string().optional(), milestoneId: z.string().optional(), fixed: z.boolean() }))
    .handler(({ input, context }) =>
      mutateProject(context.supabase, input.projectId, (p) => {
        if (input.taskId) {
          const t = p.tasks.find((x) => x.id === input.taskId);
          if (!t) throw new ORPCError("NOT_FOUND", { message: "タスクが見つかりません" });
          t.fixed = input.fixed;
        }
        if (input.milestoneId) {
          const hit = findMilestone(p, input.milestoneId);
          if (!hit) throw new ORPCError("NOT_FOUND", { message: "予定が見つかりません" });
          p.milestones[hit.i] = { ...hit.m, id: input.milestoneId, fixed: input.fixed };
        }
        return { ok: true };
      }),
    ),

  /** 進め方の案（またはテンプレート＝案A）を企画に反映（共同承認前の下書き） */
  applyPlan: authedProcedure
    .input(z.object({ projectId: z.string(), option: z.enum(["A", "B", "C"]), source: z.enum(["ai", "template"]).default("ai"), draft: optionDraftSchema.optional(), templateId: z.string().optional() }))
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const now = today();
      const current = await getProject(sb, input.projectId);
      const artist = await getArtist(sb, current.artistId);
      if (current.phase >= 2) throw new ORPCError("BAD_REQUEST", { message: "共同承認に進んだ企画の計画は置き換えられません。「変更を記録」から行ってください" });
      if (input.source === "ai" && !input.draft) throw new ORPCError("BAD_REQUEST", { message: "AIの案が見つかりません。もう一度「進め方の案」を出してください" });
      ensureLiveGoal(current, artist);
      const bm = await getBenchmarks(sb);
      const o = input.source === "ai" && input.draft ? optionFromDraft(input.option, input.draft, current, artist, now, bm) : buildOptions(current, artist, now, bm).find((x) => x.key === (input.option as OptionKey))!;
      const tpl = await getTemplate(sb, input.templateId && input.templateId !== "standard" ? input.templateId : null);
      await mutateProject(sb, input.projectId, (p) => {
        ensureLiveGoal(p, artist);
        const g = generatePlan(o, p, now, tpl);
        const { listenersGoal, liveGoal } = projectShape(p);
        const end = g.milestones[g.milestones.length - 1]?.date ?? addDays(now, 90);
        p.tasks = g.tasks;
        p.milestones = g.milestones;
        p.budget = g.budget;
        if (tpl.id !== "standard") p.templateId = tpl.id;
        else delete p.templateId;
        p.planSource = input.source === "template" ? `テンプレート「${tpl.name}」から作成（共同承認前の下書き）` : `AI案${o.key}「${o.title}」を採用・テンプレート「${tpl.name}」（共同承認前の下書き）`;
        p.period = `${now.slice(0, 7).replace("-", "/")} – ${addDays(end, 28).slice(0, 7).replace("-", "/")}（予定）`;
        p.model.capacity = o.capacity;
        p.model.listeners = o.listenersTarget;
        if (listenersGoal) {
          listenersGoal.target = o.listenersTarget;
          listenersGoal.due = (o.show ?? o.release ?? end).slice(0, 7);
        }
        if (liveGoal && o.show) {
          liveGoal.target = o.capacity;
          liveGoal.due = o.show;
        }
        p.goals.forEach((x) => {
          if (x.due === "未定") x.due = addDays(end, 28).slice(0, 7);
        });
        p.changes.unshift({
          id: nextChangeId(p),
          date: now,
          title: input.source === "template" ? `テンプレート「${tpl.name}」から計画を作成` : `AI案${o.key}「${o.title}」を計画に反映`,
          type: "計画作成",
          areas: ["日程", "担当", "予算", "タスク"],
          cost: 0,
          days: 0,
          judgement: "権限内",
          status: "調整済み",
          by: "WS",
          memo: "企画の共同承認で確定",
        });
      });
      return { ok: true };
    }),

  /** 企画の段階を進める。協議 → 共同承認 は判断待ちを作り、本人＋WSの確認がそろうと実行中になる */
  advancePhase: authedProcedure.input(z.object({ projectId: z.string() })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    const artist = await getArtist(sb, (await getProject(sb, input.projectId)).artistId);
    const r = await mutateProject(sb, input.projectId, (p) => {
      if (p.phase === 0) {
        p.phase = 1;
        return { phase: 1, approval: false, p };
      }
      if (p.phase === 1) {
        if (!p.tasks.length) throw new ORPCError("BAD_REQUEST", { message: "先に計画（日程・担当・予算・タスク）を作ってください" });
        // 目標は共同承認で決めるので、足りないものはその前に補う
        ensureLiveGoal(p, artist);
        p.phase = 2;
        return { phase: 2, approval: true, p };
      }
      if (p.phase === 3) {
        p.phase = 4;
        return { phase: 4, approval: false, p };
      }
      if (p.phase === 2) throw new ORPCError("BAD_REQUEST", { message: "共同承認（判断待ち）がそろうと、実行中に進みます" });
      throw new ORPCError("BAD_REQUEST", { message: "振り返りタブで結果を記録すると完了します" });
    });
    if (r.approval) {
      await insertApproval(sb, {
        id: newId("A"),
        kind: "project",
        projectId: r.p.id,
        artistId: r.p.artistId,
        ref: "PROJECT",
        title: `「${r.p.title}」の共同承認（企画書）`,
        reason: "企画の目的・日程・予算・役割の確定には、本人とWSの共同承認が必要",
        due: addDays(today(), 7),
        ws: false,
        artist: false,
      });
    }
    return { phase: r.phase };
  }),

  /** 振り返りを記録：結果を柱の数値に反映し、ナレッジに登録して企画を完了にする */
  recordReview: authedProcedure
    .input(
      z.object({
        projectId: z.string(),
        results: z.array(z.object({ goalId: z.string(), result: z.number() })),
        good: z.array(z.string()),
        issues: z.array(z.string()),
        next: z.array(z.string()),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const now = today();
      const project = await getProject(sb, input.projectId);
      if (project.phase < 3) throw new ORPCError("BAD_REQUEST", { message: "実行中・本番後の企画だけ振り返りを記録できます" });
      const artist = await getArtist(sb, project.artistId);
      const added = ensureLiveGoal(project, artist);
      const result = (id: string) => input.results.find((x) => x.goalId === id)?.result;

      // 収支の目標に入れた結果の合計（円）
      const nets = project.goals.filter((g) => g.unit === "円以上").map((g) => result(g.id)).filter((v): v is number => v != null);
      const net = nets.length ? nets.reduce((x, y) => x + y, 0) : null;

      // キャリアプランの柱に反映
      const careerUpdates: string[] = [];
      const touched = new Set<string>();
      await mutateArtist(sb, project.artistId, (a) => {
        project.goals.forEach((g) => {
          const v = result(g.id);
          if (v == null || !g.pillar || g.unit === "円以上") return;
          const pillar = a.plan.pillars.find((x) => x.id === g.pillar);
          const kpi = pillar?.kpis.find((k) => k.label === g.label || (/動員/.test(g.label) && /動員/.test(k.label)));
          if (!pillar || !kpi) return;
          touched.add(`${pillar.id}:${kpi.label}`);
          if (kpi.unset) {
            careerUpdates.push(`柱「${pillar.name}」の${kpi.label}を 未入力 → ${fmt(v)}${kpi.unit} に更新`);
            setKpiNow(kpi, v);
          } else if (v > kpi.now) {
            careerUpdates.push(`柱「${pillar.name}」の${kpi.label}を ${fmt(kpi.now)} → ${fmt(v)}${kpi.unit} に更新`);
            kpi.now = v;
          } else {
            careerUpdates.push(`柱「${pillar.name}」の${kpi.label}は ${fmt(kpi.now)}${kpi.unit} のまま（今回 ${fmt(v)}${kpi.unit}）`);
          }
        });
        // 作品をリリースした企画は、作品の柱の「作」の指標を1つ進める
        const work = a.plan.pillars.find((x) => x.id === "work");
        const rel = projectShape(project).releaseName;
        const workKpi = work?.kpis.find((k) => k.unit === "作");
        if (work && workKpi && !workKpi.unset && rel && rel !== "シングル" && !touched.has(`work:${workKpi.label}`)) {
          // 作品数を Chartmetric で数えているときは、あとから取り込んだ値と二重にならないようにする
          if (a.plan.chartmetric?.latest?.works != null) careerUpdates.push(`柱「${work.name}」の${workKpi.label}は、「数字」で Chartmetric の値を取り込んで更新`);
          else {
            careerUpdates.push(`柱「${work.name}」の${workKpi.label}を ${workKpi.now} → ${workKpi.now + 1}${workKpi.unit} に更新`);
            workKpi.now += 1;
          }
        }
        // 収支は、企画に入っていない収入・支出があるので自動では反映せず、プランの画面で合計の案を出す
        const moneyKpi = a.plan.pillars.flatMap((x) => x.kpis.map((k) => ({ pillar: x.name, k }))).find((x) => isMoneyKpi(x.k));
        if (moneyKpi && net !== null) careerUpdates.push(`柱「${moneyKpi.pillar}」の${moneyKpi.k.label}は、プランの画面で、企画の収支の合計を確かめて反映`);
        careerUpdates.push(`次のキャリアレビュー（${a.plan.nextReview.replace(/-/g, "/")}）の議題に追加`);
      });

      const kpis = project.goals.map((g) => {
        const v = result(g.id);
        const money = g.unit === "円以上";
        const target = money ? "±0以上" : `${fmt(g.target)}${g.unit}`;
        if (v == null) return { label: g.label, target, result: "未入力", verdict: "未入力" };
        const ok = v >= g.target;
        const verdict = ok ? "達成" : money ? "未達" : `未達（${Math.round((v / (g.target || 1)) * 100)}%）`;
        return { label: g.label, target, result: money ? `${v >= 0 ? "+" : ""}${fmt(v)}円` : `${fmt(v)}${g.unit}`, verdict };
      });

      const trends = artist.plan.chartmetric?.releases?.length ? await loadTrends(sb, artist.id, artist.plan.chartmetric.releases) : null;
      const effects = trends ? projectEffects(project, trends.effects).filter((e) => !e.readyOn) : [];
      await mutateProject(sb, input.projectId, (p) => {
        if (added && result(added.id) != null) ensureLiveGoal(p, artist);
        p.review = { recordedAt: now, kpis, good: input.good, issues: input.issues, next: input.next, careerUpdates, ...(net !== null && { net }) };
        p.phase = 5;
        p.period = p.period.replace("（予定）", "（完了）");
        p.tasks.forEach((t) => {
          if (/振り返り|収支の確認/.test(t.affects ?? "") && t.status !== "完了") t.status = "完了";
        });
      });
      await insertKnowledge(sb, {
        projectId: project.id,
        artistId: project.artistId,
        title: project.title,
        date: now.slice(0, 7).replace("-", "/"),
        metrics: kpis.filter((k) => k.result !== "未入力").slice(0, 3).map((k) => [k.label, `${k.result}（目標 ${k.target}）`] as [string, string]).concat(effects.map((e): [string, string] => [`「${e.title}」発売前後28日の変化`, effectText(e)])),
        learning: [...input.next].join("／") || "—",
      });
      return { ok: true, careerUpdates };
    }),
};
