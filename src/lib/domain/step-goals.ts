/**
 * ステップごとの数字の目標（その時期の終わりに、柱の指標がどこまで来ているか）。
 * 期限の目標は柱が持ち、途中の時期の目標はステップが持つ。案はここで計算し、人が直して決める。
 */
import { formatKpi, stepStart } from "./calc";
import { monthlyTargets, type ListenersPath } from "./growth";
import { isListenersKpi, type Kpi, type PillarKey, type Step, type StepGoal } from "./types";

export const goalKey = (pillar: PillarKey, label: string) => `${pillar}|${label}`;

const monthNo = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;

/** 各ステップの終わりの月（YYYY-MM）。次のステップが始まる前の月。最後は期限の年の12月。読めなければ null */
export function stepEndMonths(steps: Pick<Step, "label">[], horizonYear: number): (string | null)[] {
  return steps.map((_, i) => {
    if (i === steps.length - 1) return `${horizonYear}-12`;
    const next = stepStart(steps[i + 1].label);
    return next ? ymOf(monthNo(next) - 1) : null;
  });
}

/** 目標らしい丸め。大きい数は細かい端数を出さない */
export function roundGoal(v: number) {
  const a = Math.abs(v);
  const step = a >= 10000 ? 100 : a >= 1000 ? 10 : 1;
  return Math.round(v / step) * step;
}

/**
 * 途中の時期の目標の案。「いま」から期限の目標までを、時期の長さで割り振る。
 * 月間リスナーは、選んだ案（listenersPath）があればその伸び方に合わせ、なければ毎月同じ割合で増える形にする。
 * 返すのは最後以外のステップの分（最後は柱の目標そのもの）。すでに終わっている時期と、いまか目標が分からない指標は入れない。
 */
export function proposeStepGoals(args: {
  pillars: { id: PillarKey; kpis: Pick<Kpi, "label" | "now" | "target" | "unit" | "unset">[] }[];
  steps: Pick<Step, "label">[];
  horizonYear: number;
  path?: Pick<ListenersPath, "base" | "points"> | null;
  /** 今日（YYYY-MM-DD） */
  today: string;
}): Record<string, number>[] {
  const { pillars, steps, horizonYear, path, today } = args;
  const ends = stepEndMonths(steps, horizonYear);
  const start = monthNo(today);
  const total = monthNo(`${horizonYear}-12`) - start;
  return steps.slice(0, -1).map((_, i) => {
    const end = ends[i];
    const share = end ? (monthNo(end) - start) / total : (i + 1) / steps.length;
    const out: Record<string, number> = {};
    if (!(share > 0 && share < 1)) return out;
    for (const p of pillars)
      for (const k of p.kpis) {
        if (k.unset || !Number.isFinite(k.target) || k.target === k.now) continue;
        let v: number;
        if (isListenersKpi(k)) {
          const m = path && end ? monthlyTargets(path, k.target).find((x) => x.month === end) : undefined;
          v = m ? m.value : k.now > 0 && k.target > 0 ? k.now * (k.target / k.now) ** share : k.now + (k.target - k.now) * share;
        } else v = k.now + (k.target - k.now) * share;
        out[goalKey(p.id, k.label)] = roundGoal(v);
      }
    return out;
  });
}

/** i 番目のステップの終わりの目標。最後のステップは柱の目標値。決めていなければ null */
export function stepGoalOf(steps: Pick<Step, "goals">[], i: number, pillar: PillarKey, k: Pick<Kpi, "label" | "target">): number | null {
  if (i === steps.length - 1) return k.target;
  return steps[i]?.goals?.find((g) => g.pillar === pillar && g.label === k.label)?.value ?? null;
}

/** i 番目のステップの終わりの目標を「月間リスナー 135,000人」の形で。どのステップにも途中の目標がなければ空（期限の目標の繰り返しになるため） */
export function stepGoalLines(steps: Pick<Step, "goals">[], pillars: { id: PillarKey; kpis: Pick<Kpi, "label" | "target" | "unit">[] }[], i: number): string[] {
  if (!steps.some((s, j) => j < steps.length - 1 && s.goals?.length)) return [];
  return pillars.flatMap((p) =>
    p.kpis.flatMap((k) => {
      const v = stepGoalOf(steps, i, p.id, k);
      return v === null ? [] : [`${k.label} ${formatKpi(v, k.unit)}`];
    }),
  );
}

/** いまある指標の分だけを残す（指標の名前を変えたり外したりしたもの・最後のステップの分は捨てる） */
export function cleanGoals(steps: Step[], pillars: { id: PillarKey; kpis: Pick<Kpi, "label">[] }[]): Step[] {
  const keys = new Set(pillars.flatMap((p) => p.kpis.map((k) => goalKey(p.id, k.label))));
  return steps.map(({ goals, ...s }, i) => {
    const kept = i === steps.length - 1 ? [] : (goals ?? []).filter((g) => keys.has(goalKey(g.pillar, g.label)) && Number.isFinite(g.value));
    return kept.length ? { ...s, goals: kept } : s;
  });
}

/** 画面の入力（key → 文字）から保存する形へ */
export function goalsFromInputs(inputs: Record<string, string>): StepGoal[] {
  return Object.entries(inputs).flatMap(([key, v]) => {
    if (v.trim() === "" || !Number.isFinite(Number(v))) return [];
    const [pillar, ...rest] = key.split("|");
    return [{ pillar: pillar as PillarKey, label: rest.join("|"), value: Number(v) }];
  });
}
