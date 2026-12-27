import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calcModel, currentStep, diffDays, fmt, formatKpi, formatNow, isLate, pillarProgress, planChecks, progress, today, weekday } from "@/lib/domain/calc";
import { DEAL_STAGES, PHASES, WS_NAME, type Benchmarks } from "@/lib/domain/constants";
import { countryShares, domesticAreas, playlistText, sharePct } from "@/lib/domain/audience";
import { currentAudience, effectText, RELEASE_LABEL, topTracks, type Audience } from "@/lib/domain/chartmetric";
import { monthlyTargets } from "@/lib/domain/growth";
import { scopeNote } from "@/lib/domain/scope-check";
import { songLine } from "@/lib/domain/songs";
import { stepGoalLines } from "@/lib/domain/step-goals";
import { METRICS, monthly, type MetricSeries } from "@/lib/domain/metrics";
import { renewalText, verdictText } from "@/lib/domain/plan-period";
import { successors } from "@/lib/domain/schedule";
import { isListenersKpi, type Approval, type Artist, type Deal, type Knowledge, type Project, type Song } from "@/lib/domain/types";
import { listMetrics, loadTrends, type Trends } from "@/server/metrics";
import { getBenchmarks, listApprovals, listArtists, listDeals, listKnowledge, listProjects, listSongs } from "@/server/repo";

/**
 * AI に渡す社内データの文章。全体の要約に、いま見ているアーティスト・企画の詳細を足す。
 * 割合・遅れ・必要な伸びなどは、AI に計算させず、画面と同じ計算をここで済ませて渡す。
 */

const pct = (n: number) => `${Math.round(n * 100)}%`;
const section = (title: string, lines: string[]) => (lines.length ? `## ${title}\n${lines.join("\n")}` : "");
const join = (parts: string[]) => parts.filter(Boolean).join("\n\n");
/** ステップの終わりの数字の目標（決めているものだけ） */
const goalsText = (pl: Artist["plan"], i: number) => {
  const xs = stepGoalLines(pl.steps, pl.pillars, i);
  return xs.length ? `。終わりの目標：${xs.join("、")}` : "";
};

function artistSummary(a: Artist) {
  const pl = a.plan;
  return `- ${a.name}（id: ${a.id}）${a.role}。プラン${pl.status}、${pl.horizon}に「${pl.vision}」。柱の進み具合：${pl.pillars.map((p) => `${p.name}${pct(pillarProgress(p))}`).join("・")}。次のレビュー ${pl.nextReview}`;
}
function projectSummary(p: Project, artists: Artist[], now: string) {
  const late = p.tasks.filter((t) => isLate(t, now)).length;
  const next = p.milestones.find((m) => m.date >= now);
  return `- 「${p.title}」（id: ${p.id}）${artists.find((a) => a.id === p.artistId)?.name ?? ""}・${PHASES[p.phase]}・${p.types.join("＋")}・${p.tasks.length ? `進み具合${progress(p)}%、遅れ${late}件` : "計画はまだない"}${next ? `、次の予定 ${next.date} ${next.label}` : ""}`;
}

function artistDetail(a: Artist, series: MetricSeries[], deals: Deal[], trends: Trends, now: string, songs: Song[], projects: Project[]) {
  const pl = a.plan;
  const listeners = pl.pillars.flatMap((p) => p.kpis).find(isListenersKpi);
  const months = Math.max(1, Math.round(diffDays(now, `${parseInt(pl.horizon)}-12-31`) / 30.4));
  const growth =
    listeners && !listeners.unset && listeners.now > 0 && listeners.target > listeners.now
      ? `- 月間リスナーの目標に届くには、今から${months}か月、毎月およそ${((Math.pow(listeners.target / listeners.now, 1 / months) - 1) * 100).toFixed(1)}%の伸びが必要`
      : "";
  const targets = pl.listenersPath && listeners ? monthlyTargets(pl.listenersPath, listeners.target).filter((m) => m.month >= now.slice(0, 7)).slice(0, 6) : [];
  const history = series.flatMap((s) => {
    // 「直近1か月の再生数」は、下の月ごとの再生数と数え方が違って紛らわしいので、どちらか一方だけ渡す
    if (s.key === "youtube_monthly_views" && trends.plays.some((p) => p.key === "youtube_daily_views" && p.trend.last)) return [];
    const meta = METRICS.find((m) => m.key === s.key);
    const rows = monthly(s.points, 7).reverse();
    return rows.length ? [`- ${meta?.label}：${rows.map((r) => `${r.month} ${fmt(r.point.value)}${r.point.estimated ? "（推定）" : ""}`).join("、")}${meta?.unit ?? ""}`] : [];
  });
  return join([
    `# 詳しく：${a.name}（id: ${a.id}）`,
    section("本人", [
      `- 活動：${a.role}`,
      ...(pl.purpose ? [`- 何のために音楽をやっているか：${pl.purpose}`] : []),
      ...(pl.memo?.want ? [`- 大事にしたいこと：${pl.memo.want}`] : []),
      ...(pl.memo?.worry ? [`- 不安・課題：${pl.memo.worry}`] : []),
      ...(pl.portfolio ? [`- 核：${pl.portfolio.core}`, `- 大切にしていること：${pl.portfolio.values.join("、")}`] : []),
      ...(pl.interview ? [`- インタビューの要約：${pl.interview.summary}`] : []),
    ]),
    section(`柱（${pl.horizon}の目標）`, [...pl.pillars.map((p) => `- ${p.name}（id: ${p.id}）${p.goal}：${p.kpis.map((k) => `${k.label} 策定時${k.unset ? "未入力" : formatKpi(k.base, k.unit)}→いま${formatNow(k)}→目標${formatKpi(k.target, k.unit)}`).join("、")}`), growth].filter(Boolean)),
    section("ステップ", pl.steps.map((s, i) => `- step ${i}${i === currentStep(pl.steps, now) ? "（いまここ）" : ""}：${s.label} ${s.text}（重点：${s.focus.map((f) => pl.pillars.find((p) => p.id === f)?.name ?? f).join("・")}）${goalsText(pl, i)}`)),
    section("構想中の企画", pl.ideas.map((x) => `- step ${x.step}：${x.title}`)),
    section("月間リスナーの月ごとの目標", targets.map((m) => `- ${m.month}末 ${fmt(m.value)}人`)),
    section("数字の推移（月の最後の値）", history),
    section(
      "月ごとの再生数（その月に増えた回数）",
      trends.plays.flatMap((p) => (p.trend.month.length ? [`- ${p.label}${p.key === "spotify_daily_streams" && pl.chartmetric?.streams ? `（主な${pl.chartmetric.streams.tracks}曲の合計。全曲ではない）` : ""}：${p.trend.month.slice(-13).map((b) => `${b.key} ${fmt(b.value)}回${b.partial ? "（途中まで）" : ""}`).join("、")}（データがあるのは ${p.trend.last} まで）`] : [])),
    ),
    section(
      "リリース前後28日の変化（発売前の28日と発売日からの28日。ほかの活動の影響も含むので、リリースだけの効果とは言い切れない）",
      trends.effects.filter((e) => !e.readyOn).slice(0, 8).map((e) => `- ${e.date}「${e.title}」（${RELEASE_LABEL[e.type]}）：${effectText(e)}${e.overlaps.length ? `。前後に「${e.overlaps.join("」「")}」も出ている` : ""}`),
    ),
    section("主な曲の Spotify 再生数（直近30日の多い順）", topTracks(pl.chartmetric?.tracks).slice(0, 12).map((t) => `- 「${t.title}」${t.released ?? "発売日不明"}：直近30日 ${t.last30 === null ? "不明" : `${fmt(t.last30)}回`}、累計 ${fmt(t.total)}回`)),
    section(
      "リスナーの多い地域（Spotify。会場選び・ツアーの順番の参考。多くは推定なので、順位と大まかな差だけを使い、人数や動員の見込みには換算しない）",
      [
        ["国内", domesticAreas(pl.chartmetric?.regions).slice(0, 10)] as const,
        ["国", countryShares(pl.chartmetric?.regions).slice(0, 6)] as const,
      ].flatMap(([label, rows]) => (rows.length ? [`- ${label}：${rows.map((r, i) => `${i + 1}位 ${r.name} ${sharePct(r.share)}`).join("、")}（上位に入った分の中での割合、${pl.chartmetric?.regions?.date} 時点）`] : [])),
    ),
    section("載っているプレイリスト（編集部・有力なもの。この1年に載り、いまも載っている）", (pl.chartmetric?.playlists ?? []).slice(0, 10).map((p) => `- ${p.addedAt} ${playlistText(p)}`)),
    section("プランの期限と次のプラン", [
      ...(renewalText(pl, now) ? [`- ${renewalText(pl, now)}`] : []),
      ...(pl.next ? [`- 次のプランの案（まだ切り替わっていない）：${pl.next.horizon}に「${pl.next.vision}」。${pl.next.steps.map((s) => `${s.label} ${s.text || "未記入"}`).join("、")}`] : []),
    ]),
    section("終わったプランの結果", (pl.past ?? []).slice(0, 2).map((x) => `- ${x.horizon}まで「${x.vision}」：${x.pillars.flatMap((p) => p.kpis).map(verdictText).join("、")}。できたこと：${x.review.good.join("／") || "—"}。課題：${x.review.issues.join("／") || "—"}。次に活かすこと：${x.review.next.join("／") || "—"}`)),
    section("最近のレビュー", pl.reviews.slice(0, 3).map((r) => `- ${r.date} ${r.kind}：${r.summary}。決めたこと：${r.decisions.join("、")}`)),
    section(
      "WSの業務範囲（このアーティストとの契約。書いていない業務は標準で提供）",
      pl.scope
        ? (["個別協議", "担当外"] as const).flatMap((lv) => {
            const items = Object.entries(pl.scope!).filter(([, v]) => v === lv).map(([k]) => k);
            return items.length ? [`- ${lv === "個別協議" ? "個別に協議する業務" : "原則担当しない業務"}：${items.join("、")}`] : [];
          })
        : [],
    ),
    section("曲（収録候補。段階と、権利の確認状況）", songs.slice(0, 30).map((s) => songLine(s, projects))),
    section("案件", deals.slice(0, 15).map((d) => `- ${d.date}「${d.title}」${DEAL_STAGES[d.stage] ?? ""}・${d.fee}・次：${d.next}${d.sensitive ? "（本人と協議が必要）" : ""}`)),
  ]);
}

function projectDetail(p: Project, now: string, bm: Benchmarks, audience: Audience | null, scope: Artist["plan"]["scope"]) {
  const scopeText = (t: Project["tasks"][number]) => {
    const n = scopeNote(t, scope);
    return n ? (n.conflict ? `、WSの担当外の業務（${n.item}）だが実行がWSになっている` : `、個別協議${n.item ? `（${n.item}）` : ""}`) : "";
  };
  const m = p.model;
  const c = calcModel(p, bm);
  const late = p.tasks.filter((t) => isLate(t, now));
  return join([
    `# 詳しく：企画「${p.title}」（id: ${p.id}）`,
    section("概要", [`- 段階：${PHASES[p.phase]}、期間：${p.period}、${p.pastPlan ? "前のプランで終わった企画" : `キャリアプランの step ${p.step}`}`, `- 目的：${p.purpose.join("、")}`, `- 位置づけ：${p.why}`]),
    section("目標", p.goals.map((g) => `- ${g.label}：いま${g.now === null ? "未入力" : `${fmt(g.now)}${g.unit}`}→目標${fmt(g.target)}${g.unit}（期限 ${g.due}、根拠 ${g.basis || "未記入"}）`)),
    m.capacity
      ? section("収支の見込み（社内の計算）", [
          `- 前提：想定リスナー${fmt(m.listeners)}人、転換率${m.conv}%、キャパ${fmt(m.capacity)}人、チケット${fmt(m.price)}円${m.record ? `、本人の過去の転換率${m.record}%` : "、本人の過去の転換率は不明"}`,
          `- 想定の動員${fmt(c.attendance)}人、満員に必要な転換率${c.required.toFixed(2)}%、売上${fmt(c.revenue)}円、予算${fmt(c.total)}円、差し引き${fmt(c.net)}円`,
        ])
      : "",
    section("計画チェック", planChecks(p, now, bm, audience).map((x) => `- ${x.text}`)),
    section("主な予定", p.milestones.map((x) => `- ${x.date} ${x.label}`)),
    section("遅れているタスク", late.map((t) => `- 「${t.title}」期限 ${t.due}（${diffDays(t.due, now)}日超過）・${t.status}。影響する仕事：${t.affects || "未設定"}。後ろにつながるタスク：${successors(p, { taskId: t.id }).map((x) => x.title).slice(0, 8).join("、") || "なし"}`)),
    section("タスク", p.tasks.map((t) => `- [${t.status}] ${t.title}（${WS_NAME[t.ws]}、${t.start}〜${t.due}${t.assignee ? "" : "、担当なし"}${scopeText(t)}）`)),
    section("予算", p.budget.map((b) => `- ${b.category}・${b.item}：予算${b.plan === null ? "未確定" : `${fmt(b.plan)}円`}、確定${b.committed === null ? "—" : `${fmt(b.committed)}円`}、支払済${b.paid === null ? "—" : `${fmt(b.paid)}円`}`)),
    section("最近の変更", p.changes.slice(0, 8).map((x) => `- ${x.date} ${x.title}（${x.status}、費用${fmt(x.cost)}円、${x.days}日）`)),
    p.review ? section("振り返り", [...p.review.kpis.map((k) => `- ${k.label}：目標${k.target} 結果${k.result} ${k.verdict}`), `- よかった：${p.review.good.join("、")}`, `- 課題：${p.review.issues.join("、")}`]) : "",
  ]);
}

const knowledgeLine = (k: Knowledge, artists: Artist[]) => `- ${k.date}「${k.title}」${artists.find((a) => a.id === k.artistId)?.name ?? ""}：${k.metrics.map(([l, v]) => `${l} ${v}`).join("、")}。学び：${k.learning}`;
const approvalLine = (a: Approval, artists: Artist[], now: string) => `- ${a.due}まで${a.due < now ? `（${diffDays(a.due, now)}日超過）` : ""}：${a.title}（${artists.find((x) => x.id === a.artistId)?.name ?? ""}、理由：${a.reason}、WS ${a.ws ? "確認済" : "未確認"}・本人 ${a.artist ? "確認済" : "未確認"}）`;

export interface AiData {
  text: string;
  artists: Artist[];
  projects: Project[];
  artist: Artist | null;
  project: Project | null;
  bm: Benchmarks;
}

/** 詳細を入れるアーティスト・企画の上限（送る量と費用を抑えるため） */
const DETAIL_MAX = 3;
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s/g, "");

/** 社内データを集める。画面で開いているものに加え、mentioned（質問の文章）に名前が出てくるアーティスト・企画の詳細も入れる */
export async function loadAiData(sb: SupabaseClient, by: { artistId?: string; projectId?: string; mentioned?: string }): Promise<AiData> {
  const now = today();
  const [artists, projects, approvals, knowledge, bm] = await Promise.all([listArtists(sb), listProjects(sb), listApprovals(sb), listKnowledge(sb), getBenchmarks(sb)]);
  const project = projects.find((p) => p.id === by.projectId) ?? null;
  const artist = artists.find((a) => a.id === (project?.artistId ?? by.artistId)) ?? null;
  const said = norm(by.mentioned ?? "");
  const pick = <T,>(open: T | null, all: T[], name: (x: T) => string) => [...new Set([...(open ? [open] : []), ...all.filter((x) => said.includes(norm(name(x))))])].slice(0, DETAIL_MAX);
  const projectsIn = pick(project, projects, (p) => p.title);
  const artistsIn = pick(artist, artists, (a) => a.name);
  const details = await Promise.all(
    artistsIn.map(async (a) => {
      const [series, deals, trends, songs] = await Promise.all([listMetrics(sb, a.id), listDeals(sb, a.id), loadTrends(sb, a.id, a.plan.chartmetric?.releases), listSongs(sb, { artistId: a.id })]);
      return { id: a.id, text: artistDetail(a, series, deals, trends, now, songs, projects), audience: currentAudience(a.plan, trends.listeners.month, trends.listeners.last) };
    }),
  );
  const pending = approvals.filter((a) => !(a.ws && a.artist)).sort((a, b) => a.due.localeCompare(b.due));
  const text = join([
    `今日：${now}（${weekday(now)}）`,
    section("アーティスト", artists.map(artistSummary)),
    section("企画", projects.map((p) => projectSummary(p, artists, now))),
    section("判断待ち（期限の近い順）", pending.map((a) => approvalLine(a, artists, now))),
    section("社内の目安（仮の目安を含む）", [`- 告知から本番まで ${bm.announceWeeksMin}〜${bm.announceWeeksMax}週`, `- ライブ転換率（動員÷月間リスナー） ${bm.convMin}〜${bm.convMax}%`, `- 物販を買う人の割合 ${bm.merchRateMin}〜${bm.merchRateMax}%`, `- 根拠：${bm.note}`]),
    section("過去の振り返り（ナレッジ）", knowledge.slice(0, 30).map((k) => knowledgeLine(k, artists))),
    "※「詳しく」がないアーティスト・企画は、上の一覧の要約だけを渡しています。細かい数字は「データにない」のではなく、この相談に含まれていないだけです。名前を挙げて質問するか、その画面を開けば答えられます。",
    ...details.map((d) => d.text),
    ...projectsIn.map((p) => projectDetail(p, now, bm, details.find((d) => d.id === p.artistId)?.audience ?? null, artists.find((a) => a.id === p.artistId)?.plan.scope ?? null)),
  ]);
  return { text, artists, projects, artist, project, bm };
}
