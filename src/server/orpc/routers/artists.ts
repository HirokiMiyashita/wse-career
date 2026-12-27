import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { addDays, setKpiNow, today } from "@/lib/domain/calc";
import { unreviewedProjects } from "@/lib/domain/agenda";
import { ARTIST_COLORS } from "@/lib/domain/constants";
import { isHex } from "@/lib/domain/color";
import { ensureLiveGoal, projectShape } from "@/lib/domain/plan-generator";
import { retimePath } from "@/lib/domain/growth";
import { cleanGoals } from "@/lib/domain/step-goals";
import { horizonOf, MAX_YEARS, NEXT_PLAN_REF, PLAN_REF, remapStep, yearOf } from "@/lib/domain/plan-period";
import { isListenersKpi, type Artist, type PillarKey, type Project } from "@/lib/domain/types";
import { getArtist, insertApproval, insertArtist, insertProject, listArtists, listProjects, mutateArtist, mutateProject, newId, withdrawPlanApprovals } from "@/server/repo";
import { adviseGrowth, designPortfolio, draftSteps, draftVisionLadder, draftVisions, INFERABLE_LABEL, readInterview, type InterviewDraft } from "@/server/ai/claude";
import { fetchCurrentNumbers, fetchPeers, searchChartmetricArtists } from "@/server/chartmetric";
import { clearMetrics, listMetrics, loadTrends, syncMetrics } from "@/server/metrics";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminProcedure, authedProcedure, employeeProcedure } from "../base";

type StatedField = "listeners" | "live" | "works" | "releases" | "money";
/**
 * インタビューで本人が挙げた数字を、現在地の欄に入れられる形にそろえる。
 * 収支が語られておらず、収入と支出の両方が語られているときだけ、ここで差を計算する（AIには計算させない）。
 */
function statedNumbers(raw: InterviewDraft["numbers"]): { field: StatedField; value: number; quote: string }[] {
  const first = new Map<string, { value: number; quote: string }>();
  for (const n of raw) if (Number.isFinite(n.value) && n.quote.trim() && !first.has(n.field)) first.set(n.field, { value: n.value, quote: n.quote.trim().slice(0, 200) });
  const income = first.get("income");
  const expense = first.get("expense");
  if (!first.has("money") && income && expense) first.set("money", { value: income.value - expense.value, quote: `収入：${income.quote}／支出：${expense.quote}` });
  const out: { field: StatedField; value: number; quote: string }[] = [];
  for (const field of ["listeners", "live", "works", "releases", "money"] as const) {
    const n = first.get(field);
    if (!n) continue;
    // 収支だけはマイナスと小数（万円）を認める。ほかは 0 以上の整数
    if (field === "money") out.push({ field, value: Math.round(n.value * 10) / 10, quote: n.quote });
    else if (n.value >= 0) out.push({ field, value: Math.round(n.value), quote: n.quote });
  }
  return out;
}

const pillarKey = z.enum(["work", "live", "fan", "base"]);
const scopeLevel = z.enum(["提供", "個別協議", "担当外"]);
const interviewSchema = z.object({ summary: z.string(), source: z.string(), inferred: z.array(z.object({ label: z.string().max(40), basis: z.string().max(400), confirmedAt: z.string().optional() })).max(10).optional() });
const portfolioSchema = z.object({ core: z.string(), persona: z.string(), values: z.array(z.string()), keywords: z.array(z.string()) });
const hex = z.string().refine(isHex, "色は #RRGGBB で指定してください");
const designSchema = z.object({
  tagline: z.string().trim().min(1).max(40),
  bg: hex,
  accent: hex,
  font: z.enum(["gothic", "mincho", "display"]),
  hero: z.enum(["glow", "flat", "grid"]),
  align: z.enum(["left", "center"]),
  reason: z.string(),
});
const pathPoint = z.object({ date: z.iso.date(), value: z.number().nonnegative() });
const scenarioKey = z.enum(["steady", "standard", "stretch"]);
const listenersPathSchema = z.object({
  scenario: scenarioKey,
  base: pathPoint,
  points: z.array(pathPoint).min(1),
  basis: z.object({ peers: z.array(z.string()), counts: z.array(z.number().int()), computedAt: z.iso.date() }),
  retimed: z.boolean().optional(),
});
const planPillars = z.array(
  z.object({ id: pillarKey, name: z.string().min(1), goal: z.string(), kpis: z.array(z.object({ label: z.string().min(1), base: z.number(), now: z.number(), target: z.number(), unit: z.string(), unset: z.boolean().optional() })) }),
);
const stepGoal = z.object({ pillar: pillarKey, label: z.string(), value: z.number().finite() });
const planStep = z.object({ label: z.string().min(1), text: z.string(), focus: z.array(pillarKey), vision: z.string().max(500).optional(), visionWhy: z.string().max(500).optional(), goals: z.array(stepGoal).max(40).optional() });
/** AI に下書きを頼むときに渡す、本人についての情報 */
const aboutArtist = z.object({
  artistName: z.string(),
  role: z.string(),
  base: z.string(),
  horizon: z.string(),
  purpose: z.string(),
  interview: z.string(),
  want: z.string(),
  worry: z.string(),
  /** 現在地。分かっているものだけ（例: 月間リスナー 93,441人） */
  numbers: z.array(z.string()),
});
const chartmetricLink = z.object({ id: z.number().int().positive(), name: z.string().min(1) });
const clean = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);

export const artistsRouter = {
  list: authedProcedure.handler(({ context }) => listArtists(context.supabase)),

  get: authedProcedure.input(z.object({ id: z.string() })).handler(({ input, context }) => getArtist(context.supabase, input.id)),

  /** 目指す姿の案を AI が3つ出す（保存はしない） */
  draftVisions: employeeProcedure.input(aboutArtist).handler(({ input }) => draftVisions(input)),

  /** 1・2・3・5年など複数の期間の目指す姿の案を、つながるように一度に出す（保存はしない）。horizons と同じ順の案を返す */
  draftVisionLadder: employeeProcedure
    .input(aboutArtist.omit({ horizon: true }).extend({ horizons: z.array(z.string().min(1)).min(1).max(5) }))
    .handler(({ input }) => draftVisionLadder(input)),

  /** 時期ごとのステップの下書きを AI が作る（保存はしない） */
  draftSteps: employeeProcedure
    .input(
      aboutArtist.extend({
        vision: z.string().min(1),
        pillars: z.array(z.object({ id: pillarKey, name: z.string(), goal: z.string(), kpis: z.array(z.string()) })).min(1),
        listenersPath: z.array(pathPoint),
        /** goals は、その時期の終わりの数字の目標（「月間リスナー 135,000人」など） */
        steps: z.array(z.object({ label: z.string(), text: z.string(), vision: z.string().optional(), goals: z.array(z.string()).max(20).optional() })).min(1).max(10),
      }),
    )
    .handler(({ input }) => draftSteps(input)),

  /** 新しいアーティストとキャリアプラン（下書き）を作成 */
  create: authedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        role: z.string(),
        base: z.string(),
        scope: z.record(z.string(), scopeLevel),
        memo: z.object({ want: z.string(), worry: z.string() }),
        years: z.number().int().min(1).max(10),
        vision: z.string().min(1),
        pillars: z.array(
          z.object({
            id: pillarKey,
            name: z.string(),
            goal: z.string(),
            kpis: z.array(z.object({ label: z.string(), base: z.number(), now: z.number(), target: z.number(), unit: z.string(), unset: z.boolean().optional() })),
          }),
        ),
        steps: z.array(planStep.extend({ label: z.string() })).min(1),
        firstProject: z.object({ make: z.boolean(), title: z.string(), types: z.array(z.string()) }),
        reviewDate: z.string(),
        purpose: z.string().optional(),
        interview: interviewSchema.nullable().optional(),
        portfolio: portfolioSchema.nullable().optional(),
        chartmetric: chartmetricLink.nullable().optional(),
        listenersPath: listenersPathSchema.nullable().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const existing = await listArtists(sb);
      const id = newId("a");
      const horizonYear = Number(today().slice(0, 4)) + input.years;
      const artist: Artist = {
        id,
        name: input.name,
        role: [input.role, input.base].filter(Boolean).join("／"),
        color: ARTIST_COLORS[existing.length % ARTIST_COLORS.length],
        plan: {
          horizon: `${horizonYear}年末`,
          years: input.years,
          vision: input.vision,
          pillars: input.pillars,
          steps: cleanGoals(input.steps.map((s) => ({ ...s, text: s.text || "（未入力）" })), input.pillars),
          ideas: [],
          nextReview: input.reviewDate,
          reviews: [],
          status: "下書き",
          scope: input.scope,
          memo: input.memo,
          ...(input.purpose?.trim() ? { purpose: input.purpose.trim() } : {}),
          ...(input.interview ? { interview: { ...input.interview, recordedAt: today() } } : {}),
          ...(input.portfolio ? { portfolio: { ...input.portfolio, values: clean(input.portfolio.values), keywords: clean(input.portfolio.keywords), updatedAt: today() } } : {}),
          ...(input.chartmetric ? { chartmetric: input.chartmetric } : {}),
          ...(input.listenersPath ? { listenersPath: input.listenersPath } : {}),
        },
      };
      await insertArtist(sb, artist);
      let projectId: string | null = null;
      if (input.firstProject.make) {
        projectId = newId("P");
        const fan = input.pillars.find((p) => p.id === "fan")?.kpis[0];
        const step = input.steps[0];
        const project: Project = {
          id: projectId,
          artistId: id,
          title: input.firstProject.title || "最初の企画",
          types: input.firstProject.types.length ? input.firstProject.types : ["未定"],
          linked: "",
          phase: 0,
          period: "未定",
          purpose: [step.text || "最初のステップ"],
          goals: fan
            ? [{ id: "G1", label: fan.label, now: fan.now, target: Math.round(fan.now + (fan.target - fan.now) / input.steps.length), unit: fan.unit, due: "未定", basis: "キャリアプランから逆算", pillar: "fan" }]
            : [],
          model: { listeners: 0, conv: 1, capacity: 0, price: 3000, merchRate: 30, merchSpend: 3000, plays: 0, perPlay: 0.4 },
          milestones: [],
          tasks: [],
          budget: [],
          changes: [],
          planSource: null,
          step: 0,
          pillars: step.focus,
          why: `${step.label}のステップ「${step.text}」の最初の企画。`,
        };
        ensureLiveGoal(project, artist);
        const { liveName, liveGoal, listenersGoal } = projectShape(project);
        if (liveName) project.goals.push({ id: `G${project.goals.length + 1}`, label: "ライブ単体の収支", now: null, target: 0, unit: "円以上", due: "未定", basis: "チケット＋物販 − 会場・制作・物販原価", pillar: "base" });
        project.model.capacity = liveGoal?.target ?? 0;
        project.model.listeners = listenersGoal?.target ?? 0;
        await insertProject(sb, project);
      }
      await insertApproval(sb, {
        id: newId("A"),
        kind: "plan",
        projectId: null,
        artistId: id,
        ref: PLAN_REF,
        title: `${input.name} のキャリアプランの合意`,
        reason: "キャリアプランの確定には、本人とWSの合意が必要",
        due: input.reviewDate,
        ws: false,
        artist: false,
      });
      return { id, projectId };
    }),

  /** インタビュー（貼り付けた文章・PDF・テキストファイル）を AI で読み、プランとポートフォリオの下書きを返す（保存はしない） */
  readInterview: employeeProcedure
    .input(z.object({ text: z.string().optional(), file: z.instanceof(File).optional(), artistName: z.string().optional(), years: z.number().int().optional() }))
    .handler(async ({ input }) => {
      const horizon = input.years ? `${Number(today().slice(0, 4)) + input.years}年末` : undefined;
      const draft = await readInterview({ text: input.text, file: input.file, artistName: input.artistName, horizon });
      const inferred = draft.inferred.filter((x) => x.basis.trim()).map((x) => ({ label: INFERABLE_LABEL[x.field], basis: x.basis.trim() }));
      return { ...draft, inferred, numbers: statedNumbers(draft.numbers), source: input.file?.name ?? "貼り付け" };
    }),

  /**
   * 何のために音楽をやっているか・ポートフォリオ・インタビューの要約を保存する。
   * 本人の考えをまとめたもので、計画（目指す姿・柱・ステップ）ではないため、合意は取り直さない。
   */
  savePortfolio: authedProcedure
    .input(z.object({ artistId: z.string(), purpose: z.string(), portfolio: portfolioSchema, tagline: z.string().max(40).optional(), interview: interviewSchema.nullable().optional() }))
    .handler(({ input, context }) =>
      mutateArtist(context.supabase, input.artistId, (a) => {
        const purpose = input.purpose.trim();
        if (purpose) a.plan.purpose = purpose;
        else delete a.plan.purpose;
        // 見た目は別の操作で決めるので、ここでは引き継ぐ（キャッチコピーだけは手で直せる）
        const design = a.plan.portfolio?.design;
        const tagline = input.tagline?.trim();
        a.plan.portfolio = {
          core: input.portfolio.core.trim(),
          persona: input.portfolio.persona.trim(),
          values: clean(input.portfolio.values),
          keywords: clean(input.portfolio.keywords),
          updatedAt: today(),
          ...(design && { design: tagline ? { ...design, tagline } : design }),
          // 公開中かどうかと、載せる項目も引き継ぐ（公開ページは保存した内容ですぐ変わる）
          ...(a.plan.portfolio?.publishedAt && { publishedAt: a.plan.portfolio.publishedAt }),
          ...(a.plan.portfolio?.show && { show: a.plan.portfolio.show }),
        };
        if (input.interview) a.plan.interview = { ...input.interview, recordedAt: today() };
        return { ok: true };
      }),
    ),

  /** ポートフォリオの見た目の案を AI に出させる（保存はしない）。previous を渡すと、それとは違う方向の案を出す */
  designPortfolio: employeeProcedure.input(z.object({ artistId: z.string(), previous: designSchema.optional() })).handler(async ({ input, context }) => {
    const a = await getArtist(context.supabase, input.artistId);
    const pf = a.plan.portfolio;
    if (!pf) throw new ORPCError("BAD_REQUEST", { message: "先にポートフォリオの内容を入れてください" });
    const d = await designPortfolio({ name: a.name, role: a.role, purpose: a.plan.purpose ?? "", core: pf.core, persona: pf.persona, values: pf.values, keywords: pf.keywords, interview: a.plan.interview?.summary, previous: input.previous });
    const draft = { ...d, tagline: d.tagline.trim().slice(0, 40), bg: d.bg.trim(), accent: d.accent.trim() };
    if (!draft.tagline || !isHex(draft.bg) || !isHex(draft.accent)) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "AIの案をうまく受け取れませんでした。もう一度試してください" });
    return draft;
  }),

  /** ポートフォリオを外部に公開する／公開をやめる。公開ページに出るのは、ポートフォリオの内容と見た目だけ（インタビューの要約や計画は出さない） */
  setPortfolioPublished: employeeProcedure.input(z.object({ artistId: z.string(), published: z.boolean() })).handler(({ input, context }) =>
    mutateArtist(context.supabase, input.artistId, (a) => {
      const pf = a.plan.portfolio;
      if (!pf) throw new ORPCError("BAD_REQUEST", { message: "先にポートフォリオの内容を入れてください" });
      if (input.published) pf.publishedAt = today();
      else delete pf.publishedAt;
      return { ok: true };
    }),
  ),

  /** Chartmetric から取り込んだ月間リスナー・主な曲の再生数・作品の一覧・プレイリストを、ポートフォリオ（公開ページを含む）に載せるかを決める */
  setPortfolioShow: employeeProcedure.input(z.object({ artistId: z.string(), show: z.object({ listeners: z.boolean(), streams: z.boolean(), releases: z.boolean(), playlists: z.boolean() }) })).handler(({ input, context }) =>
    mutateArtist(context.supabase, input.artistId, (a) => {
      const pf = a.plan.portfolio;
      if (!pf) throw new ORPCError("BAD_REQUEST", { message: "先にポートフォリオの内容を入れてください" });
      if (Object.values(input.show).some(Boolean)) pf.show = input.show;
      else delete pf.show;
      return { ok: true };
    }),
  ),

  /** 選んだ見た目を保存する。null で見た目を外して、もとの表示に戻す */
  saveDesign: employeeProcedure.input(z.object({ artistId: z.string(), design: designSchema.nullable() })).handler(({ input, context }) =>
    mutateArtist(context.supabase, input.artistId, (a) => {
      if (!a.plan.portfolio) throw new ORPCError("BAD_REQUEST", { message: "先にポートフォリオの内容を入れてください" });
      if (input.design) a.plan.portfolio.design = input.design;
      else delete a.plan.portfolio.design;
      return { ok: true };
    }),
  ),

  /** キャリアレビューを記録 */
  addReview: authedProcedure
    .input(
      z.object({
        artistId: z.string(),
        summary: z.string(),
        decisions: z.array(z.string()),
        nextActions: z.array(z.string()),
        nextReview: z.string(),
      }),
    )
    .handler(async ({ input, context }) => {
      const projects = await listProjects(context.supabase);
      await mutateArtist(context.supabase, input.artistId, (a) => {
      const discussed = unreviewedProjects(a, projects).map((p) => p.id);
      a.plan.reviews.unshift({
        date: today(),
        kind: "キャリアレビュー",
        participants: `${a.name}・WS代表`,
        summary: input.summary || "（まとめ未入力）",
        decisions: input.decisions.length ? input.decisions : ["—"],
        nextActions: input.nextActions.length ? input.nextActions : ["—"],
        projects: discussed,
      });
      a.plan.nextReview = input.nextReview || addDays(today(), 90);
      });
      return { ok: true };
    }),

  /** 現在地の更新：柱の指標の「いま」を更新する（本人の合意は不要） */
  updateKpis: authedProcedure
    .input(z.object({ artistId: z.string(), values: z.array(z.object({ pillarId: pillarKey, label: z.string(), now: z.number() })) }))
    .handler(({ input, context }) =>
      mutateArtist(context.supabase, input.artistId, (a) => {
        input.values.forEach((v) => {
          const k = a.plan.pillars.find((p) => p.id === v.pillarId)?.kpis.find((x) => x.label === v.label);
          if (k) setKpiNow(k, v.now);
        });
        return { ok: true };
      }),
    ),

  /** 削除すると一緒に消えるものの件数（確認の画面に出す） */
  removalImpact: adminProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    const count = async (table: string) => {
      const { count: n, error } = await sb.from(table).select("*", { count: "exact", head: true }).eq("artist_id", input.artistId);
      if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `件数を数えられませんでした：${error.message}` });
      return n ?? 0;
    };
    const [projects, approvals, songs, deals, knowledge, members, invitations] = await Promise.all(
      ["projects", "approvals", "songs", "deals", "knowledge", "members", "invitations"].map(count),
    );
    return { projects, approvals, songs, deals, knowledge, members, invitations };
  }),

  /**
   * アーティストを削除する（管理者のみ・取り消せない）。確認のため名前を入れてもらう。
   * 企画・判断待ち・楽曲・案件・ナレッジ・本人用のURL・数字の推移・本人のメンバー情報と招待は、DB の on delete cascade で消える。
   * 本人のログインアカウントは DB の外（auth）なので、ここで消す。
   */
  remove: adminProcedure.input(z.object({ artistId: z.string(), confirmName: z.string() })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    const artist = await getArtist(sb, input.artistId);
    if (input.confirmName.trim() !== artist.name.trim()) throw new ORPCError("BAD_REQUEST", { message: "確認のために入れた名前が一致しません" });
    const admin = createAdminClient();
    // アカウントの ID は、アーティストを消すと members ごと消えるので先に控える
    const { data: accounts, error: listErr } = await admin.from("members").select("id").eq("artist_id", artist.id);
    if (listErr) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `本人のアカウントを確認できませんでした：${listErr.message}` });
    const { data: gone, error } = await sb.from("artists").delete().eq("id", artist.id).select("id");
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `削除できませんでした：${error.message}` });
    if (!gone?.length) throw new ORPCError("FORBIDDEN", { message: "削除できませんでした（権限がないか、すでに削除されています）" });
    const failed: string[] = [];
    for (const { id } of accounts ?? []) {
      const { error: e } = await admin.auth.admin.deleteUser(id);
      if (e && e.status !== 404) {
        console.error("本人のアカウントを削除できませんでした", id, e);
        failed.push(id);
      }
    }
    return { name: artist.name, accounts: (accounts ?? []).length - failed.length, failedAccounts: failed.length };
  }),

  /** Chartmetric のアーティストを名前で探す（候補を返すだけ） */
  searchChartmetric: employeeProcedure.input(z.object({ q: z.string().trim().min(1) })).handler(({ input }) => searchChartmetricArtists(input.q)),

  /** 現在地に使う数値（月間リスナー・作品数・直近1年の曲数）を取る。アーティストを登録する前でも使える（保存はしない） */
  currentNumbers: employeeProcedure.input(z.object({ chartmetricId: z.number().int().positive() })).handler(({ input }) => fetchCurrentNumbers(input.chartmetricId)),

  /** 似たアーティストの月間リスナーの推移。目標の候補は画面側で計算する（src/lib/domain/growth.ts） */
  growthPeers: employeeProcedure.input(z.object({ chartmetricId: z.number().int().positive() })).handler(({ input }) => fetchPeers(input.chartmetricId)),

  /** 計算済みの3案から、本人に合うものを AI がすすめる（選ぶのは人。保存はしない） */
  adviseGrowth: employeeProcedure
    .input(
      z.object({
        artistName: z.string(),
        listeners: z.number().positive(),
        proposals: z.array(z.object({ scenario: scenarioKey, points: z.array(pathPoint).min(1) })).length(3),
        vision: z.string(),
        purpose: z.string(),
        interview: z.string(),
        want: z.string(),
        worry: z.string(),
      }),
    )
    .handler(({ input }) => adviseGrowth(input)),

  /** Chartmetric のどのアーティストかを設定する（null で解除） */
  linkChartmetric: employeeProcedure
    .input(z.object({ artistId: z.string(), chartmetric: chartmetricLink.nullable() }))
    .handler(async ({ input, context }) => {
      const changed = await mutateArtist(context.supabase, input.artistId, (a) => {
        const before = a.plan.chartmetric?.id;
        if (before === input.chartmetric?.id) return false;
        if (input.chartmetric) a.plan.chartmetric = input.chartmetric;
        else delete a.plan.chartmetric;
        delete a.plan.listenersPath; // 前のアーティストと比べて出した案なので残さない
        return true;
      });
      if (changed) await clearMetrics(context.supabase, input.artistId);
      return { ok: true };
    }),

  /** 数字の推移（取り込み済みの履歴） */
  metrics: authedProcedure.input(z.object({ artistId: z.string() })).handler(({ input, context }) => listMetrics(context.supabase, input.artistId)),

  /** 月間リスナーと再生数の、日・月・年ごとの推移 */
  trends: authedProcedure
    .input(z.object({ artistId: z.string() }))
    .handler(async ({ input, context }) => loadTrends(context.supabase, input.artistId, (await getArtist(context.supabase, input.artistId)).plan.chartmetric?.releases)),

  /** 数字をいま取り込む（定期実行はしないので、更新したいときに押す） */
  syncMetrics: employeeProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => syncMetrics(context.supabase, await getArtist(context.supabase, input.artistId))),

  /** 月間リスナー・作品数・直近1年の曲数の最新値を Chartmetric から取る（保存はしない。画面で確認して updateKpis で保存する） */
  fetchLatest: employeeProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    const a = await getArtist(context.supabase, input.artistId);
    if (!a.plan.chartmetric) throw new ORPCError("BAD_REQUEST", { message: "先に Chartmetric のアーティストを選んでください" });
    return fetchCurrentNumbers(a.plan.chartmetric.id);
  }),

  /** プランの見直し：目指す姿・柱・ステップ・期限を変える。確定済みのプランは下書きに戻し、本人＋WSの合意を取り直す */
  /** AI が推測で埋めた項目を、本人に確かめたものとして記録する */
  confirmInferred: employeeProcedure.input(z.object({ artistId: z.string(), labels: z.array(z.string()).min(1) })).handler(({ input, context }) =>
    mutateArtist(context.supabase, input.artistId, (a) => {
      a.plan.interview?.inferred?.forEach((x) => {
        if (input.labels.includes(x.label) && !x.confirmedAt) x.confirmedAt = today();
      });
      return { ok: true };
    }),
  ),

  /** WS の業務範囲を変える（契約の内容なので、合意の取り直しは要らない）。項目は増やさず、いまある項目の扱いだけを変える */
  updateScope: employeeProcedure.input(z.object({ artistId: z.string(), scope: z.record(z.string(), scopeLevel) })).handler(({ input, context }) =>
    mutateArtist(context.supabase, input.artistId, (a) => {
      const cur = a.plan.scope ?? {};
      a.plan.scope = Object.fromEntries(Object.keys(cur).map((k) => [k, input.scope[k] ?? cur[k]]));
      return { ok: true };
    }),
  ),

  updatePlan: authedProcedure
    .input(
      z.object({
        artistId: z.string(),
        vision: z.string().min(1),
        pillars: planPillars,
        /** from は、もとのステップの番号（新しく足したものは null） */
        steps: z.array(planStep.extend({ from: z.number().int().min(0).nullable().optional() })).min(1),
        /** 省略すると、いまのものを残す */
        listenersPath: listenersPathSchema.optional(),
        /** 期限の年。省略すると変えない */
        horizonYear: z.number().int().optional(),
        reason: z.string().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const from = input.steps.map((s) => s.from);
      const tracked = from.some((x) => x != null);
      const move = (step: number) => (tracked ? remapStep(from, step) : Math.min(step, input.steps.length - 1));
      const r = await mutateArtist(sb, input.artistId, (a) => {
        const wasConfirmed = a.plan.status === "確定";
        const oldYear = yearOf(a.plan.horizon);
        const year = input.horizonYear ?? oldYear;
        const before = a.plan.horizon;
        if (year !== oldYear) {
          const thisYear = Number(today().slice(0, 4));
          if (year < thisYear || year > thisYear + MAX_YEARS) throw new ORPCError("BAD_REQUEST", { message: `期限は${thisYear}年末から${thisYear + MAX_YEARS}年末の間で選んでください` });
          if (wasConfirmed && !input.reason?.trim()) throw new ORPCError("BAD_REQUEST", { message: "期限を変える理由を入力してください" });
          a.plan.horizon = horizonOf(year);
          a.plan.years = Math.max(1, a.plan.years + year - oldYear);
        }
        a.plan.vision = input.vision;
        a.plan.pillars = input.pillars;
        if (input.listenersPath) a.plan.listenersPath = input.listenersPath;
        const path = a.plan.listenersPath;
        const target = input.pillars.flatMap((p) => p.kpis).find(isListenersKpi)?.target;
        if (path && target !== undefined && path.points.at(-1)?.date !== `${year}-12-31`) a.plan.listenersPath = retimePath(path, year, target);
        a.plan.steps = cleanGoals(input.steps.map(({ label, text, focus, goals }) => ({ label, text, focus, goals })), input.pillars);
        a.plan.ideas = a.plan.ideas.map((x) => ({ ...x, step: move(x.step) }));
        if (wasConfirmed) {
          a.plan.status = "下書き";
          a.plan.reviews.unshift({
            date: today(),
            kind: "プランの見直し",
            participants: "WS",
            summary: input.reason?.trim() || "キャリアプランを見直した（本人の合意待ち）",
            decisions: [...(year !== oldYear ? [`期限：${before} → ${a.plan.horizon}`] : []), `目指す姿：${input.vision}`, ...input.steps.map((s) => `${s.label}：${s.text}`)],
            nextActions: ["本人と見直した内容を確認し、合意する"],
          });
        }
        return { wasConfirmed, name: a.name, confirmedBefore: a.plan.reviews.some((x) => x.kind === "キャリアプラン策定"), horizon: year !== oldYear ? `（期限を${a.plan.horizon}に変更）` : "", due: a.plan.nextReview };
      });
      // ステップの番号が変わった企画を、同じステップに置き直す
      for (const p of (await listProjects(sb)).filter((x) => x.artistId === input.artistId && !x.pastPlan && move(x.step) !== x.step)) {
        await mutateProject(sb, p.id, (x) => {
          x.step = move(p.step);
        });
      }
      // 下書きのまま直したときも、片方が済ませた承認は前の内容へのものなので取り直す
      const { given } = await withdrawPlanApprovals(sb, input.artistId, PLAN_REF);
      const revision = r.confirmedBefore || r.wasConfirmed;
      await insertApproval(sb, {
        id: newId("A"),
        kind: "plan",
        projectId: null,
        artistId: input.artistId,
        ref: PLAN_REF,
        title: revision ? `${r.name} のキャリアプランの見直しの合意${r.horizon}` : `${r.name} のキャリアプランの合意${r.horizon}`,
        reason: revision ? "目指す姿・柱・ステップ・期限を見直したため、本人とWSの合意が必要" : "キャリアプランの確定には、本人とWSの合意が必要",
        due: revision ? addDays(today(), 14) : r.due,
        ws: false,
        artist: false,
      });
      return { needsAgreement: r.wasConfirmed || given };
    }),

  /**
   * 次の期間のプランを保存する。submit なら合意に出す。
   * 保存するたびに前の合意は取り下げるので、直す前の内容で切り替わることはない。
   */
  saveNextPlan: authedProcedure
    .input(
      z.object({
        artistId: z.string(),
        /** 開いたときの履歴の数。ほかの人が先に切り替えていたら保存しない */
        pastCount: z.number().int().min(0),
        startYear: z.number().int(),
        years: z.number().int().min(1).max(MAX_YEARS),
        vision: z.string().trim().min(1, "目指す姿を入力してください"),
        pillars: planPillars,
        steps: z.array(planStep).min(1),
        listenersPath: listenersPathSchema.nullable(),
        review: z.object({ good: z.array(z.string()), issues: z.array(z.string()), next: z.array(z.string()) }),
        carry: z.record(z.string(), z.number().int().min(0)),
        ideas: z.record(z.string(), z.number().int().min(0).nullable()),
        submit: z.boolean(),
      }),
    )
    .handler(async ({ input, context }) => {
      const sb = context.supabase;
      const review = { good: clean(input.review.good), issues: clean(input.review.issues), next: clean(input.review.next) };
      const thisYear = Number(today().slice(0, 4));
      if (Math.abs(input.startYear - thisYear) > 1) throw new ORPCError("BAD_REQUEST", { message: "始まりの年が正しくありません。画面を開き直してください" });
      const current = await getArtist(sb, input.artistId);
      if (input.submit) {
        if (current.plan.status === "下書き") throw new ORPCError("BAD_REQUEST", { message: "いまのプランがまだ下書きです。先に、いまのプランの合意を記録してください" });
        if (![...review.good, ...review.issues, ...review.next].length) throw new ORPCError("BAD_REQUEST", { message: "いまのプランの振り返りを入力してください" });
        if (input.steps.some((s) => !s.text.trim())) throw new ORPCError("BAD_REQUEST", { message: "ステップの「この時期にやること」をすべて入力してください" });
      }
      await withdrawPlanApprovals(sb, input.artistId, NEXT_PLAN_REF);
      const year = input.startYear + input.years - 1;
      const last = input.steps.length - 1;
      const r = await mutateArtist(sb, input.artistId, (a) => {
        if ((a.plan.past?.length ?? 0) !== input.pastCount) throw new ORPCError("CONFLICT", { message: "すでに次のプランに切り替わっています。画面を開き直してください" });
        const target = input.pillars.flatMap((p) => p.kpis).find(isListenersKpi)?.target;
        const path = input.listenersPath && target !== undefined ? (input.listenersPath.points.at(-1)?.date === `${year}-12-31` ? input.listenersPath : retimePath(input.listenersPath, year, target)) : null;
        a.plan.next = {
          id: a.plan.next?.id ?? newId("PL"),
          status: input.submit ? "合意待ち" : "作成中",
          savedAt: today(),
          startYear: input.startYear,
          years: input.years,
          horizon: horizonOf(year),
          vision: input.vision,
          pillars: input.pillars,
          steps: cleanGoals(input.steps, input.pillars),
          ...(path ? { listenersPath: path } : {}),
          review,
          carry: Object.fromEntries(Object.entries(input.carry).map(([id, s]) => [id, Math.min(s, last)])),
          ideas: Object.fromEntries(Object.entries(input.ideas).map(([id, s]) => [id, s === null ? null : Math.min(s, last)])),
        };
        return { name: a.name, horizon: a.plan.next.horizon };
      });
      if (input.submit) {
        await insertApproval(sb, {
          id: newId("A"),
          kind: "plan",
          projectId: null,
          artistId: input.artistId,
          ref: NEXT_PLAN_REF,
          title: `${r.name} の次のキャリアプラン（${r.horizon}まで）の合意`,
          reason: "合意がそろうと、次のプランに切り替わります。それまでは、いまのプランのまま進みます",
          due: addDays(today(), 14),
          ws: false,
          artist: false,
        });
      }
      return { ok: true };
    }),

  /** 次のプランの下書きをやめる（いまのプランは変わらない） */
  discardNextPlan: authedProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    await withdrawPlanApprovals(context.supabase, input.artistId, NEXT_PLAN_REF);
    return mutateArtist(context.supabase, input.artistId, (a) => {
      delete a.plan.next;
      return { ok: true };
    });
  }),

  /** ロードマップに構想中の企画を追加 */
  addIdea: authedProcedure
    .input(z.object({ artistId: z.string(), title: z.string().min(1), pillars: z.array(pillarKey), step: z.number().int().min(0) }))
    .handler(({ input, context }) =>
      mutateArtist(context.supabase, input.artistId, (a) => {
        if (a.plan.ideas.some((x) => x.title === input.title)) return { added: false };
        a.plan.ideas.push({
          id: newId("I"),
          step: Math.min(input.step, a.plan.steps.length - 1),
          title: input.title,
          pillars: input.pillars as PillarKey[],
        });
        return { added: true };
      }),
    ),

  /** 本人用のURL（初回の登録用リンク）と、登録済みの本人アカウント */
  access: authedProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    const [{ data: links, error }, { data: members }] = await Promise.all([
      sb.from("artist_links").select("token, created_at, expires_at, revoked_at, used_count").eq("artist_id", input.artistId).order("created_at", { ascending: false }),
      sb.from("members").select("display_name, email, status").eq("kind", "artist").eq("artist_id", input.artistId),
    ]);
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `本人用URLを取得できませんでした：${error.message}` });
    const now = new Date().toISOString();
    const active = (links ?? []).find((l) => !l.revoked_at && !l.used_count && l.expires_at > now) ?? null;
    return {
      link: active ? { token: active.token as string, expiresAt: active.expires_at as string, usedCount: active.used_count as number } : null,
      members: (members ?? []).map((m) => ({ name: (m.display_name as string) || (m.email as string), email: m.email as string, status: m.status as string })),
    };
  }),

  /** 本人用のURLを発行する（有効なものがあれば取り消してから新しく発行） */
  issueLink: authedProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    await getArtist(sb, input.artistId);
    const now = new Date();
    await sb.from("artist_links").update({ revoked_at: now.toISOString() }).eq("artist_id", input.artistId).is("revoked_at", null);
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const token = Buffer.from(bytes).toString("base64url");
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const { error } = await sb.from("artist_links").insert({ token, artist_id: input.artistId, created_by: context.user.id, expires_at: expiresAt });
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `本人用URLを発行できませんでした：${error.message}` });
    return { token, expiresAt };
  }),

  /** 本人用のURLを使えなくする */
  revokeLink: authedProcedure.input(z.object({ artistId: z.string() })).handler(async ({ input, context }) => {
    const { error } = await context.supabase.from("artist_links").update({ revoked_at: new Date().toISOString() }).eq("artist_id", input.artistId).is("revoked_at", null);
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `取り消せませんでした：${error.message}` });
    return { ok: true };
  }),
};
