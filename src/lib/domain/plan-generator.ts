import { addDays, diffDays, fmt, parseDate, toISO } from "@/lib/domain/calc";
import { isListenersKpi, type Artist, type BudgetLine, type Goal, type Milestone, type Project, type Task } from "@/lib/domain/types";
import { DEFAULT_BENCHMARKS, type Benchmarks } from "@/lib/domain/constants";
import { STANDARD_TEMPLATE, type Anchor, type Condition, type MilestoneRef, type PlanTemplate, type TemplateBudget, type TemplateTask } from "@/lib/domain/template";

/**
 * 進め方の案と、採用した案を「日程・担当・予算・タスク」に展開する標準テンプレート。
 * 企画の種類（作品のリリース／ライブ）と目標から、今日を起点に3つの案を作る。
 * AI の案は、組み立て方（先行曲の本数・間隔・規模など）だけを AI が決め、日付・予算・タスクはここで計算する（optionFromDraft）。
 */
export type OptionKey = "A" | "B" | "C";
export interface PlanOption {
  key: OptionKey;
  title: string;
  /** 先行曲の配信日 */
  singles: string[];
  /** 作品の発売日（作品を含まない企画は null） */
  release: string | null;
  releaseName: string;
  /** 告知開始日（ライブを含まない企画は null） */
  announce: string | null;
  /** 公演日（ライブを含まない企画は null） */
  show: string | null;
  showName: string;
  capacity: number;
  listenersTarget: number;
  mvCount: number;
  risk: string;
  /** 目標の期限を過ぎるときの注意 */
  overdue?: string;
}

const RELEASE_TYPES = ["アルバム", "EP", "シングル"];
const LIVE_TYPES = ["ワンマン", "ツアー", "対バン・イベント", "企画ライブ"];
const N = ["①", "②", "③"];

const maxCrowd = (a: Artist) => a.plan.pillars.find((x) => x.id === "live")?.kpis.find((k) => k.unit === "人" && /動員/.test(k.label));
/**
 * ワンマン・ツアー・企画ライブなのに動員の目標がない企画に、キャリアプランの柱から目標を補う（p を書き換える）。
 * 目標がないと、振り返りで動員を記録できず、ライブの柱が進まない。対バンは動員が自分だけのものではないので補わない。
 */
export function ensureLiveGoal(p: Project, artist: Artist): Goal | null {
  const { liveName, liveGoal } = projectShape(p);
  const kpi = maxCrowd(artist);
  if (!liveName || liveName === "対バン・イベント" || liveGoal || !kpi) return null;
  const target = p.model.capacity || Math.round(kpi.now + (kpi.target - kpi.now) / Math.max(1, artist.plan.steps.length - p.step));
  const no = Math.max(0, ...p.goals.map((g) => Number(g.id.match(/^G(\d+)$/)?.[1] ?? 0))) + 1;
  const goal: Goal = { id: `G${no}`, label: kpi.label, now: kpi.unset ? null : kpi.now, target, unit: kpi.unit, due: p.milestones.find((m) => m.id === "M-show")?.date ?? "未定", basis: p.model.capacity ? "会場の規模" : "キャリアプランから逆算", pillar: "live" };
  p.goals.push(goal);
  return goal;
}

export function projectShape(p: Project) {
  const releaseName = RELEASE_TYPES.find((t) => p.types.some((x) => x.startsWith(t))) ?? null;
  const liveName = LIVE_TYPES.find((t) => p.types.some((x) => x.startsWith(t))) ?? null;
  const listenersGoal = p.goals.find((g) => g.pillar === "fan" && /リスナー/.test(g.label)) ?? p.goals.find((g) => g.pillar === "fan") ?? null;
  const liveGoal = p.goals.find((g) => g.pillar === "live" && /動員/.test(g.label)) ?? p.goals.find((g) => g.pillar === "live" && g.unit === "人") ?? null;
  const moneyGoal = p.goals.find((g) => g.unit === "円以上") ?? null;
  return { releaseName, liveName, listenersGoal, liveGoal, moneyGoal };
}

/** 次の月曜（計画の起点） */
function nextMonday(now: string) {
  const d = parseDate(now);
  const add = ((8 - d.getDay()) % 7) || 7;
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + add));
}
/** 金曜に寄せる（配信日・発売日） */
function friday(s: string) {
  const d = parseDate(s);
  return addDays(s, (5 - d.getDay() + 7) % 7);
}
/** 土曜に寄せる（公演日） */
function saturday(s: string) {
  const d = parseDate(s);
  return addDays(s, (6 - d.getDay() + 7) % 7);
}

export function planStart(now: string) {
  return nextMonday(now);
}

/** 案の日程と規模から、計算で分かる注意点 */
function optionNotes(o: Omit<PlanOption, "risk">, p: Project, artist: Artist, bm: Benchmarks) {
  const record = p.model.record;
  const notes: string[] = [];
  if (o.announce && o.show) {
    const weeks = Math.round(diffDays(o.announce, o.show) / 7);
    if (weeks < bm.announceWeeksMin) notes.push(`告知から本番まで${weeks}週。社内の目安（${bm.announceWeeksMin}〜${bm.announceWeeksMax}週）より短い。`);
    else notes.push(`告知から本番まで${weeks}週で、社内の目安（${bm.announceWeeksMin}〜${bm.announceWeeksMax}週）の範囲内。`);
  }
  if (o.show && o.listenersTarget) {
    const req = (o.capacity / o.listenersTarget) * 100;
    notes.push(`満員に必要な転換率${req.toFixed(2)}%（${record ? `本人実績 ${record}%・` : ""}社内実績 ${bm.convMin}〜${bm.convMax}%）${req > Math.max((record ?? 0) * 1.25, bm.convMax) ? "で、実績を大きく上回る。" : "で、実績の範囲に近い。"}`);
    const k = artist.plan.pillars.flatMap((x) => x.kpis).find(isListenersKpi);
    if (k && !k.unset && k.now > 0 && k.now < o.listenersTarget) notes.push(`いまの${fmt(k.now)}人のままなら${((o.capacity / k.now) * 100).toFixed(2)}%が必要。`);
  }
  if (o.mvCount > 1) notes.push("MV2本で費用が増える。");
  return notes.join("");
}

export function buildOptions(p: Project, artist: Artist, now: string, bm: Benchmarks = DEFAULT_BENCHMARKS): PlanOption[] {
  const { releaseName, liveName, listenersGoal, liveGoal } = projectShape(p);
  const start = planStart(now);
  const listenersNow = listenersGoal?.now ?? artist.plan.pillars.find((x) => x.id === "fan")?.kpis[0]?.now ?? 0;
  const listeners = listenersGoal?.target || Math.max(p.model.listeners, listenersNow) || 10000;
  const capacity = liveGoal?.target || p.model.capacity || 200;
  const rel = releaseName ?? "";
  const live = liveName ?? "ライブ";
  const isSingle = releaseName === "シングル";

  const make = (o: Omit<PlanOption, "risk">): PlanOption => ({ ...o, risk: optionNotes(o, p, artist, bm) });

  // 作品だけ／ライブだけ／両方 で日程の組み方を変える
  if (releaseName && liveName) {
    const a1 = friday(addDays(start, 56));
    const aS = isSingle ? [] : [a1, friday(addDays(a1, 35))];
    const aR = isSingle ? a1 : friday(addDays(aS[aS.length - 1], 35));
    const b1 = friday(addDays(start, 56));
    const bS = isSingle ? [] : [b1, friday(addDays(b1, 28)), friday(addDays(b1, 56))];
    const bR = isSingle ? friday(addDays(start, 84)) : friday(addDays(bS[bS.length - 1], 28));
    const cS = isSingle ? [] : [friday(addDays(start, 49))];
    const cR = isSingle ? friday(addDays(start, 49)) : friday(addDays(cS[0], 35));
    return [
      make({ key: "A", title: `${isSingle ? "" : "先行2曲 → "}${rel}発売日に${live}発表 → 8週後に${live}`, singles: aS, release: aR, releaseName: rel, announce: aR, show: saturday(addDays(aR, 56)), showName: `${live}（キャパ${capacity}）`, capacity, listenersTarget: listeners, mvCount: 1 }),
      make({ key: "B", title: `${isSingle ? "" : "先行3曲（4週間隔）→ "}${rel}発売日に${live}発表 → 10週後に${live}`, singles: bS, release: bR, releaseName: rel, announce: bR, show: saturday(addDays(bR, 70)), showName: `${live}（キャパ${capacity}）`, capacity, listenersTarget: Math.round(listeners * 1.2), mvCount: 2 }),
      make({ key: "C", title: `${rel}リリースパーティー（小規模）で手応えを測り、${live}は次の企画へ`, singles: cS, release: cR, releaseName: rel, announce: cS[0] ?? cR, show: saturday(addDays(cR, isSingle ? 49 : 14)), showName: `リリースパーティー（キャパ${Math.round(capacity * 0.6)}）`, capacity: Math.round(capacity * 0.6), listenersTarget: Math.round(listeners * 0.9), mvCount: 1 }),
    ];
  }
  if (releaseName) {
    const a1 = friday(addDays(start, 56));
    const aS = isSingle ? [] : [a1, friday(addDays(a1, 35))];
    const aR = isSingle ? a1 : friday(addDays(aS[aS.length - 1], 35));
    const b1 = friday(addDays(start, 56));
    const bS = isSingle ? [] : [b1, friday(addDays(b1, 28)), friday(addDays(b1, 56))];
    const bR = isSingle ? friday(addDays(start, 84)) : friday(addDays(bS[bS.length - 1], 28));
    const cR = friday(addDays(start, releaseName === "アルバム" ? 140 : releaseName === "EP" ? 105 : 63));
    return [
      make({ key: "A", title: isSingle ? "準備8週で配信" : `先行2曲 → ${rel}発売`, singles: aS, release: aR, releaseName: rel, announce: null, show: null, showName: "", capacity: 0, listenersTarget: listeners, mvCount: 1 }),
      make({ key: "B", title: isSingle ? "準備12週で配信＋MV2本" : `先行3曲（4週間隔）→ ${rel}発売`, singles: bS, release: bR, releaseName: rel, announce: null, show: null, showName: "", capacity: 0, listenersTarget: Math.round(listeners * 1.2), mvCount: 2 }),
      make({ key: "C", title: `先行曲なしで${rel}を発売（最短）`, singles: [], release: cR, releaseName: rel, announce: null, show: null, showName: "", capacity: 0, listenersTarget: Math.round(listeners * 0.85), mvCount: 1 }),
    ];
  }
  // ライブだけ
  const aShow = saturday(addDays(start, 112));
  const bShow = saturday(addDays(start, 140));
  const cShow = saturday(addDays(start, 84));
  return [
    make({ key: "A", title: `告知9週 → ${live}`, singles: [], release: null, releaseName: "", announce: addDays(aShow, -63), show: aShow, showName: `${live}（キャパ${capacity}）`, capacity, listenersTarget: listeners, mvCount: 0 }),
    make({ key: "B", title: `告知12週・先行チケットあり → ${live}`, singles: [], release: null, releaseName: "", announce: addDays(bShow, -84), show: bShow, showName: `${live}（キャパ${capacity}）`, capacity, listenersTarget: Math.round(listeners * 1.1), mvCount: 0 }),
    make({ key: "C", title: `小さめの会場で${live}（手応えを測る）`, singles: [], release: null, releaseName: "", announce: addDays(cShow, -56), show: cShow, showName: `${live}（キャパ${Math.round(capacity * 0.6)}）`, capacity: Math.round(capacity * 0.6), listenersTarget: listeners, mvCount: 0 }),
  ];
}

/** AI が決める、案の組み立て方。日付や金額は入れない */
export interface OptionDraft {
  title: string;
  reason: string;
  risk: string;
  /** 計画の開始から、最初の配信（ライブだけの企画は告知開始）までの週 */
  prepWeeks: number;
  /** 先行曲の本数と間隔 */
  singles: number;
  singleIntervalWeeks: number;
  /** 最後の先行曲から発売までの週 */
  releaseGapWeeks: number;
  mvCount: number;
  /** 告知開始から公演までの週 */
  announceWeeks: number;
  /** 発売から公演までの週 */
  showAfterReleaseWeeks: number;
  /** 企画の動員目標に対する、会場の規模（%） */
  capacityPercent: number;
}
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

/** 組み立て方から日程と規模を計算する。範囲を外れた値は、実行できる範囲に収める */
export function optionFromDraft(key: OptionKey, d: OptionDraft, p: Project, artist: Artist, now: string, bm: Benchmarks = DEFAULT_BENCHMARKS): PlanOption {
  const { releaseName, liveName, listenersGoal, liveGoal } = projectShape(p);
  const start = planStart(now);
  const weeks = (from: string, n: number) => addDays(from, n * 7);
  const announceWeeks = clamp(d.announceWeeks, 4, 20);
  const singles: string[] = [];
  let release: string | null = null;
  if (releaseName) {
    const first = friday(weeks(start, clamp(d.prepWeeks, 6, 60)));
    const count = releaseName === "シングル" ? 0 : clamp(d.singles, 0, 3);
    for (let i = 0; i < count; i++) singles.push(friday(weeks(first, i * clamp(d.singleIntervalWeeks, 2, 12))));
    release = count ? friday(weeks(singles[count - 1], clamp(d.releaseGapWeeks, 2, 12))) : first;
  }
  const live = liveName ?? (releaseName ? null : "ライブ");
  let show: string | null = null;
  let announce: string | null = null;
  if (live) {
    show = release ? saturday(weeks(release, clamp(d.showAfterReleaseWeeks, 1, 26))) : saturday(weeks(start, clamp(d.prepWeeks, 4, 60) + announceWeeks));
    announce = weeks(show, -announceWeeks);
    // 発売日の前後1週間なら、発売と同時に発表する
    if (release && Math.abs(diffDays(release, announce)) <= 7) announce = release;
    const earliest = weeks(start, 3);
    if (announce < earliest) announce = earliest;
  }
  const goal = liveGoal?.target || p.model.capacity;
  const capacity = live ? Math.max(10, Math.round(((goal || 200) * clamp(d.capacityPercent, 30, 100)) / 100 / 10) * 10) : 0;
  const fan = artist.plan.pillars.find((x) => x.id === "fan")?.kpis[0];
  const o: Omit<PlanOption, "risk"> = {
    key,
    title: d.title,
    singles,
    release,
    releaseName: releaseName ?? "",
    announce,
    show,
    showName: live ? `${live}（キャパ${capacity}）` : "",
    capacity,
    // 案によってリスナーが何割伸びるかは実績がないため、企画の目標のまま比べる
    listenersTarget: listenersGoal?.target || p.model.listeners || fan?.now || 0,
    mvCount: releaseName ? clamp(d.mvCount, 0, 2) : 0,
  };
  // 期限は「2027-06」「2027-06-30」のどちらか（未定もある）
  const last = show ?? release;
  const over = last ? p.goals.filter((g) => /^\d{4}-\d{2}/.test(g.due) && last.slice(0, g.due.length) > g.due) : [];
  const overNote = over.length ? `${show ? "公演" : "発売"}が、目標の期限（${[...new Set(over.map((g) => `${g.label} ${g.due.replace(/-/g, "/")}`))].join("、")}）を過ぎる。` : "";
  return { ...o, overdue: overNote || undefined, risk: overNote + optionNotes(o, p, artist, bm) + (live && !goal ? "動員の目標が未定のため、200人を基準に仮置きした規模。" : "") };
}

/** テンプレートの中身（DB の行・標準テンプレートのどちらでも） */
export type TemplateBody = Pick<PlanTemplate, "tasks" | "budget">;

/** 採用した案を、テンプレートに沿って日程・担当・予算・タスクに展開する */
export function generatePlan(o: PlanOption, p: Project, now: string, tpl: TemplateBody = STANDARD_TEMPLATE) {
  const { listenersGoal, liveGoal, moneyGoal } = projectShape(p);
  const goalIds = { listeners: listenersGoal, live: liveGoal, money: moneyGoal };
  const start = planStart(now);
  const approve = addDays(start, 11);
  const R = o.release;
  const first = o.singles[0] ?? R;
  const last = o.singles[o.singles.length - 1] ?? R;
  const songs = o.releaseName === "アルバム" ? 10 : o.releaseName === "EP" ? 5 : 1;
  const live = !!(o.show && o.announce);
  const ctx: Record<Condition, boolean> = {
    always: true,
    release: !!R,
    multiSong: !!R && o.releaseName !== "シングル",
    soloSingle: !!R && o.releaseName === "シングル" && !o.singles.length,
    eachSingle: o.singles.length > 0,
    mv: !!R && o.mvCount > 0,
    live,
    liveOnly: live && !R,
  };
  // 共通撮影：最初の先行曲のジャケットと最後の先行曲のMVの両方に間に合う日（早い方）。計画の開始から最低2週間あける
  let shoot: string | null = null;
  if (ctx.mv && first && last) {
    const latest = addDays(last, -42) < addDays(first, -44) ? addDays(last, -42) : addDays(first, -44);
    shoot = latest < addDays(start, 14) ? addDays(start, 14) : latest;
  }
  const anchorDate = (a: Anchor, j: number | null): string | null =>
    ({
      start,
      approve,
      single: j === null ? null : (o.singles[j] ?? null),
      firstSingle: first,
      lastSingle: last,
      release: R,
      announce: o.announce,
      show: o.show,
      shoot,
    })[a] ?? null;
  const showName = o.showName.replace(/（.*）/, "");
  const fill = (text: string, j: number | null) =>
    text
      .replace(/\{n\}/g, j === null ? "" : N[j])
      .replace(/\{release\}/g, o.releaseName)
      .replace(/\{show\}/g, showName)
      .replace(/\{capacity\}/g, String(o.capacity))
      .replace(/\{songs\}/g, `${songs}曲`)
      .replace(/\{mv\}/g, o.mvCount > 1 ? "（2本）" : "");
  const announceId = o.announce && o.announce === R ? "M-release" : "M-announce";
  const milestoneOf = (m: MilestoneRef | undefined, j: number | null): string | undefined => {
    if (!m) return undefined;
    if (m === "approve") return "M-approve";
    if (m === "single") return j === null ? undefined : `M-single${j}`;
    if (m === "lastSingle") return o.singles.length ? `M-single${o.singles.length - 1}` : R ? "M-release" : undefined;
    if (m === "release") return R ? "M-release" : undefined;
    if (m === "announce") return live ? announceId : undefined;
    if (m === "show") return o.show ? "M-show" : undefined;
  };

  // 1. タスクを作る
  let i = 1;
  const tasks: Task[] = [];
  /** テンプレートの問題点（編集画面の検証に使う） */
  const issues: string[] = [];
  const made: { tt: TemplateTask; j: number | null; t: Task }[] = [];
  /** できたタスクの ID → 元にしたテンプレートのタスクの key（テンプレートの編集画面で使う） */
  const sources: Record<string, string> = {};
  for (const tt of tpl.tasks) {
    const instances: (number | null)[] = tt.when === "eachSingle" ? o.singles.map((_, j) => j) : ctx[tt.when] ? [null] : [];
    for (const j of instances) {
      const s0 = anchorDate(tt.start.anchor, j);
      const d0 = anchorDate(tt.due.anchor, j);
      if (!s0 || !d0) continue;
      let s1 = addDays(s0, tt.start.offset);
      if (s1 < start) s1 = start;
      let d1 = addDays(d0, tt.due.offset);
      if (d1 < s1) {
        issues.push(`「${fill(tt.title, j)}」の期限（${d1}）が開始（${s1}）より前になるため、開始日にそろえました`);
        d1 = s1;
      }
      const g = tt.goal ? goalIds[tt.goal] : null;
      const t: Task = {
        id: `T${String(i++).padStart(2, "0")}`,
        ws: tt.ws,
        title: fill(tt.title, j),
        exec: tt.exec,
        approver: tt.approver,
        start: s1,
        due: d1,
        status: "未着手",
        goals: g ? [g.id] : [],
        lever: tt.lever ?? null,
        assignee: null,
        trigger: fill(tt.trigger, j),
        doneWhen: fill(tt.doneWhen, j),
        affects: fill(tt.affects, j),
        onChange: fill(tt.onChange, j),
        ...(tt.note ? { note: tt.note } : {}),
        ...(tt.group ? { group: tt.group } : {}),
        ...(tt.scope ? { scope: tt.scope } : {}),
        ...(tt.fixed ? { fixed: true } : {}),
      };
      const ms = milestoneOf(tt.milestone, j);
      if (ms) t.milestone = ms;
      tasks.push(t);
      made.push({ tt, j, t });
      sources[t.id] = tt.key;
    }
  }
  // 2. 前のタスクをつなぐ（先行曲ごとのタスク同士は同じ先行曲のものに）
  for (const { tt, j, t } of made) {
    tt.deps.filter((k) => !tpl.tasks.some((x) => x.key === k)).forEach((k) => issues.push(`「${t.title}」の前のタスク「${k}」がテンプレートにありません`));
    const deps = tt.deps.flatMap((key) => made.filter((m) => m.tt.key === key && (m.j === null || j === null || m.j === j)).map((m) => m.t.id));
    if (deps.length) t.deps = [...new Set(deps.filter((d) => d !== t.id))];
  }

  // 主な予定：発売・配信・告知・公演は「固定」（外や本人に約束した日）。共同承認は動かしてよい
  const milestones: Milestone[] = [
    { id: "M-approve", date: approve, label: "共同承認", fixed: false },
    ...o.singles.map((d, j) => ({ id: `M-single${j}`, date: d, label: `先行曲${N[j]} 配信${j === o.singles.length - 1 && o.mvCount ? "＋MV" : ""}`, fixed: true })),
    ...(R ? [{ id: "M-release", date: R, label: o.announce === R ? `${o.releaseName}発売・${showName}発表` : `${o.releaseName}発売`, fixed: true }] : []),
    ...(o.announce && o.announce !== R ? [{ id: "M-announce", date: o.announce, label: "告知開始", fixed: true }] : []),
    ...(o.show ? [{ id: "M-show", date: o.show, label: showName, fixed: true }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const per = (b: TemplateBudget) => (b.per === "song" ? songs : b.per === "capacity" ? o.capacity : b.per === "mv" ? o.mvCount : 1);
  const budget: BudgetLine[] = tpl.budget
    .filter((b) => (b.when === "eachSingle" ? o.singles.length > 0 : ctx[b.when]))
    .map((b) => {
      const amount = b.amount === null ? null : Math.round(b.amount * per(b) * (b.when === "eachSingle" ? o.singles.length : 1));
      return { category: b.category, item: fill(b.item, null), plan: amount, committed: amount === null ? null : 0, paid: amount === null ? null : 0 };
    });
  // 間に合わせる予定を過ぎるタスク
  for (const t of tasks) {
    const m = t.milestone ? milestones.find((x) => x.id === t.milestone) : null;
    if (m && t.due > m.date) issues.push(`「${t.title}」の期限（${t.due}）が「${m.label}」（${m.date}）より後です`);
  }
  /** 基準の日（先行曲ごとの「その先行曲の配信」を除く）。テンプレートの編集で、ガント上の日付を「基準の日から何日」に直すのに使う */
  const anchors = (["start", "approve", "firstSingle", "lastSingle", "release", "announce", "show", "shoot"] as const).flatMap((a) => {
    const d = anchorDate(a, null);
    return d ? [{ anchor: a as Anchor, date: d }] : [];
  });
  return { tasks, milestones, budget, issues, sources, anchors };
}

export function optionSummary(o: PlanOption, p: Project, now: string, tpl?: TemplateBody) {
  const g = generatePlan(o, p, now, tpl);
  const total = g.budget.reduce((s, b) => s + (b.plan ?? 0), 0);
  const required = o.show && o.listenersTarget ? (o.capacity / o.listenersTarget) * 100 : 0;
  const weeks = o.announce && o.show ? Math.round(diffDays(o.announce, o.show) / 7) : 0;
  return { total, required, weeks, taskCount: g.tasks.length, plan: g };
}
