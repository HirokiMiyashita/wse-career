import { currentStep, diffDays, formatKpi, formatNow, kpiProgress } from "./calc";
import { addMonths } from "./metrics";
import type { Artist, CareerPlan, Kpi, NextPlan, PastPlan, Project, Step } from "./types";

/** プランの期限と、次の期間への更新。判定・引き継ぎ・切り替えはすべてここで計算する */

/** 判断待ちの ref：いまのプランの合意と、次のプランへの切り替えの合意を分ける */
export const PLAN_REF = "PLAN";
export const NEXT_PLAN_REF = "NEXT";

/** 期限の何か月前から、次のプランを考えるよう知らせるか */
export const RENEW_MONTHS = 3;
/** プランの長さの上限（年） */
export const MAX_YEARS = 5;

export const yearOf = (horizon: string) => Number(horizon.slice(0, 4));
export const horizonOf = (year: number) => `${year}年末`;
const horizonEnd = (plan: Pick<CareerPlan, "horizon">) => `${yearOf(plan.horizon)}-12-31`;

/** 次のプランを考える時期か。期限まで（過ぎていれば負）の日数も返す */
export function renewal(plan: CareerPlan, now: string): { due: boolean; left: number } {
  const end = horizonEnd(plan);
  return { due: now >= addMonths(end, -RENEW_MONTHS), left: diffDays(now, end) };
}
/** 知らせの文。時期でなければ null */
export function renewalText(plan: CareerPlan, now: string): string | null {
  const { due, left } = renewal(plan, now);
  if (plan.next) return plan.next.status === "合意待ち" ? `次のプラン（${plan.next.horizon}まで）は、本人とWSの合意待ちです` : `次のプラン（${plan.next.horizon}まで）を作成中です`;
  if (!due) return null;
  return left >= 0 ? `プランの期限（${plan.horizon}）まであと${left}日。次のプランを考える時期です` : `プランの期限（${plan.horizon}）を${-left}日過ぎています。次のプランを決めてください`;
}

/* ---------- 達成の判定 ---------- */

export interface KpiVerdict {
  text: "達成" | "未達" | "未入力";
  /** 策定時から目標までの、どこまで進んだか（0〜100） */
  pct: number;
}
export function kpiVerdict(k: Kpi): KpiVerdict {
  if (k.unset) return { text: "未入力", pct: 0 };
  const reached = k.target >= k.base ? k.now >= k.target : k.now <= k.target;
  // 四捨五入で、未達なのに100%と出ないようにする
  return { text: reached ? "達成" : "未達", pct: reached ? 100 : Math.min(99, Math.round(kpiProgress(k) * 100)) };
}
export const verdictText = (k: Kpi) => {
  const v = kpiVerdict(k);
  return `${k.label} ${k.unset ? "未入力" : formatKpi(k.base, k.unit)}→${formatNow(k)}（目標${formatKpi(k.target, k.unit)}）${v.text}${v.text === "未達" ? `・${v.pct}%` : ""}`;
};
export const countReached = (kpis: Kpi[]) => kpis.filter((k) => kpiVerdict(k).text === "達成").length;

/* ---------- 期間とステップ ---------- */

/** 次のプランの最初の年。年の後半に作るなら翌年から、前半ならその年から */
export const nextStartYear = (now: string) => Number(now.slice(0, 4)) + (Number(now.slice(5, 7)) >= 7 ? 1 : 0);
export function stepLabels(startYear: number, years: number): string[] {
  return years === 1 ? [`${startYear}前半`, `${startYear}後半`] : Array.from({ length: years }, (_, i) => String(startYear + i));
}
/** ステップの名前の中の、いちばん後の年。「2027–28」は 2028。読めなければ null */
export function stepEndYear(label: string): number | null {
  const s = label.normalize("NFKC");
  const range = s.match(/(20\d{2})年?\s*[-–—~〜]\s*(20)?(\d{2})(?!\d)/);
  if (range) return 2000 + Number(range[3]);
  const years = s.match(/20\d{2}/g);
  return years ? Number(years.at(-1)) : null;
}
/** ステップの名前の中の、いちばん前の年 */
export const stepFirstYear = (label: string) => Number(label.normalize("NFKC").match(/20\d{2}/)?.[0] ?? NaN) || null;

/** 期限を変えたときに、足りない年のステップを足し、期限より後の空のステップを外す（書いてあるものは残す） */
export function fitSteps<T extends Step>(steps: T[], year: number, blank: (label: string) => T): T[] {
  const kept = steps.filter((s) => s.text.trim() || (stepFirstYear(s.label) ?? year) <= year);
  const last = Math.max(...kept.map((s) => stepEndYear(s.label) ?? 0));
  if (last <= 0) return kept;
  return [...kept, ...Array.from({ length: Math.max(0, year - last) }, (_, i) => blank(String(last + 1 + i)))];
}
/** ステップを足したり外したりしたあとの、元の番号 → 新しい番号。外したステップのものは、その前に残るステップへ */
export function remapStep(from: (number | null | undefined)[], old: number): number {
  const i = from.indexOf(old);
  if (i >= 0) return i;
  return Math.max(0, from.findLastIndex((f) => f != null && f < old));
}

/* ---------- 企画の引き継ぎと切り替え ---------- */

/** 進行中の企画を、次のプランのどのステップに置くか（最後の予定の時期から） */
export const defaultCarry = (p: Project, steps: Step[], now: string) => currentStep(steps, p.milestones.map((m) => m.date).sort().at(-1) ?? now);

/** この企画のステップ。前のプランで終わった企画は、前のプランのステップを返す */
export function stepOf(plan: CareerPlan, p: Pick<Project, "step" | "pastPlan">): Step | undefined {
  const steps = p.pastPlan ? plan.past?.find((x) => x.id === p.pastPlan)?.steps : plan.steps;
  return steps?.[p.step];
}

/** いまのプランが始まった日 */
const startedAt = (plan: CareerPlan) => plan.past?.[0]?.closedAt ?? plan.reviews.filter((r) => r.kind === "キャリアプラン策定").at(-1)?.date ?? null;

/** 次のプランに切り替え、いまのプランを履歴に移す。closed はこのプランで終わった企画 */
export function switchPlan(a: Artist, closed: PastPlan["projects"], now: string, nextReview: string) {
  const pl = a.plan;
  const next = pl.next;
  if (!next) return;
  const past: PastPlan = { id: next.id, startedAt: startedAt(pl), closedAt: now, horizon: pl.horizon, vision: pl.vision, pillars: structuredClone(pl.pillars), steps: pl.steps, review: next.review, projects: closed };
  const kpis = pl.pillars.flatMap((p) => p.kpis);
  pl.past = [past, ...(pl.past ?? [])];
  pl.pillars = next.pillars.map((p) => ({
    ...p,
    kpis: p.kpis.map((k) => {
      // 合意までの間に「いま」が更新されていれば、それを新しい出発点にする
      const cur = pl.pillars.find((x) => x.id === p.id)?.kpis.find((x) => x.label === k.label && x.unit === k.unit);
      return cur ? { label: k.label, unit: k.unit, target: k.target, base: cur.now, now: cur.now, ...(cur.unset ? { unset: true } : {}) } : { ...k, base: k.now };
    }),
  }));
  pl.horizon = next.horizon;
  pl.years = next.years;
  pl.vision = next.vision;
  pl.steps = next.steps;
  pl.ideas = pl.ideas.flatMap((x) => {
    const step = next.ideas[x.id];
    return step === null ? [] : [{ ...x, step: Math.min(step ?? 0, next.steps.length - 1) }];
  });
  if (next.listenersPath) pl.listenersPath = next.listenersPath;
  else delete pl.listenersPath;
  pl.status = "確定";
  pl.reviews.unshift({
    date: now,
    kind: "次のプランへの更新",
    participants: `${a.name}・WS`,
    summary: `${past.horizon}までのプランを締めくくり（指標${kpis.length}のうち${countReached(kpis)}を達成）、${next.horizon}までのプランに切り替えた。`,
    decisions: [`${next.horizon}に目指す姿：${next.vision}`, `最初のステップ（${next.steps[0].label}）：${next.steps[0].text || "（未入力）"}`],
    nextActions: next.review.next.length ? next.review.next : ["最初の企画の計画を作る"],
  });
  pl.nextReview = nextReview;
  delete pl.next;
}

/** 次のプランの下書きを作るときの、最初の内容 */
export function blankNext(a: Artist, now: string, years: number): Omit<NextPlan, "id" | "status" | "savedAt"> {
  const startYear = nextStartYear(now);
  const labels = stepLabels(startYear, years);
  return {
    startYear,
    years,
    horizon: horizonOf(startYear + years - 1),
    vision: a.plan.vision,
    pillars: a.plan.pillars.map((p) => ({ ...p, kpis: p.kpis.map((k) => ({ ...k, base: k.now })) })),
    steps: labels.map((label) => ({ label, text: "", focus: [] })),
    review: { good: [], issues: [], next: [] },
    carry: {},
    ideas: {},
  };
}
