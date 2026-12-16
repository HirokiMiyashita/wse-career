import { addDays, diffDays, parseDate } from "./calc";
import { monthlyTargets, type ListenersPath } from "./growth";
import { addMonths, type MetricPoint } from "./metrics";

/**
 * 月間リスナーと再生数を、日・月・年で見るための計算。
 * 月間リスナーは「直近28日に聴いた人数」なので足さず、期間の最後の値を使う。再生数は、1日に増えた数を期間で合計する。
 */

/** 1日ごとの再生数。artist_metrics の metric */
export const PLAYS = [
  { key: "spotify_daily_streams", label: "Spotify" },
  { key: "youtube_daily_views", label: "YouTube" },
] as const;
export type PlaysKey = (typeof PLAYS)[number]["key"];

export type Unit = "day" | "month" | "year";
export const UNITS: { key: Unit; label: string }[] = [
  { key: "day", label: "日" },
  { key: "month", label: "月" },
  { key: "year", label: "年" },
];
/** 日単位で画面に渡す日数 */
export const DAY_WINDOW = 366;

export interface Bucket {
  /** 2026-12-16 / 2026-12 / 2026 */
  key: string;
  value: number;
  /** 実際の値が取れず、推定で補った分が多い */
  estimated: boolean;
  /** 期間の一部しかデータがない（今月・今年や、取り始めの期間） */
  partial: boolean;
}
export type Trend = Record<Unit, Bucket[]> & { last: string | null };

const keyOf = (date: string, unit: Unit) => (unit === "day" ? date : unit === "month" ? date.slice(0, 7) : date.slice(0, 4));
const firstDay = (key: string, unit: Unit) => (unit === "day" ? key : unit === "month" ? `${key}-01` : `${key}-01-01`);
const lastDay = (key: string, unit: Unit) => (unit === "day" ? key : addDays(addMonths(firstDay(key, unit), unit === "month" ? 1 : 12), -1));
/** 推定の日がこの割合を超えたら、期間の値も推定とする */
const ESTIMATED_SHARE = 0.5;

/** 日ごとの値（古い順）を、日・月・年にまとめる */
export function toTrend(points: MetricPoint[], kind: "level" | "flow"): Trend {
  const group = (unit: Unit, src: MetricPoint[]): Bucket[] => {
    const by = new Map<string, MetricPoint[]>();
    src.forEach((p) => {
      const k = keyOf(p.date, unit);
      const list = by.get(k);
      if (list) list.push(p);
      else by.set(k, [p]);
    });
    return [...by].map(([key, list]) => {
      const end = list[list.length - 1];
      // 月末ぴったりに値がないことがあるので、人数は数日の差を許す
      const ended = diffDays(end.date, lastDay(key, unit)) <= (kind === "level" && unit !== "day" ? 5 : 0);
      if (kind === "level") return { key, value: end.value, estimated: end.estimated, partial: !ended };
      return {
        key,
        value: Math.round(list.reduce((s, p) => s + p.value, 0)),
        estimated: list.filter((p) => p.estimated).length / list.length > ESTIMATED_SHARE,
        partial: !ended || list[0].date > firstDay(key, unit),
      };
    });
  };
  const last = points.at(-1)?.date ?? null;
  return { day: last ? group("day", points.filter((p) => p.date > addDays(last, -DAY_WINDOW))) : [], month: group("month", points), year: group("year", points), last };
}

/** 月間リスナーの目標（月末・年末の値） */
export function targetBuckets(path: ListenersPath, target: number): Record<"month" | "year", { key: string; value: number }[]> {
  const month = monthlyTargets(path, target).map((m) => ({ key: m.month, value: m.value }));
  return { month, year: month.filter((m) => m.key.endsWith("-12")).map((m) => ({ key: m.key.slice(0, 4), value: m.value })) };
}

/* ---------- 取り込み：日ごとの再生数を作る ---------- */

/** 飛び飛びの「1日の再生数」の間を、前後の値から補う。maxGap 日より離れていたら補わない */
export function fillDaily(points: MetricPoint[], maxGap = 14): MetricPoint[] {
  return points.flatMap((p, i) => {
    const prev = points[i - 1];
    const gap = prev ? diffDays(prev.date, p.date) : 1;
    if (!prev || gap <= 1 || gap > maxGap) return [p];
    const between = Array.from({ length: gap - 1 }, (_, n) => ({ date: addDays(prev.date, n + 1), value: prev.value + ((p.value - prev.value) * (n + 1)) / gap, estimated: true }));
    return [...between, p];
  });
}

export interface TrackPlays {
  /** 配信開始日 */
  released: string | null;
  /** 累計の再生数（古い順） */
  total: MetricPoint[];
}
/** 配信からこの日数以内に記録が始まっていれば、配信日を 0 回として数える */
const ANCHOR_DAYS = 60;
/** 直近のこの日数は、Spotify の反映が遅れて少なく出るので使わない */
const SETTLE_DAYS = 2;
/** 最後の記録からこの日数までは、直近の増え方で補う */
const CARRY_DAYS = 14;

/**
 * 曲ごとの累計から、全曲あわせた1日ごとの再生数を作る。
 * 値が更新されなかった日（前の日と同じ累計）は記録がない日とみなし、前後で均等に割る。
 */
export function dailyPlays(tracks: TrackPlays[]): MetricPoint[] {
  const end = tracks.flatMap((t) => t.total.at(-1)?.date ?? []).sort().at(-1);
  if (!end) return [];
  const grand = tracks.reduce((s, t) => s + (t.total.at(-1)?.value ?? 0), 0);
  const days = new Map<string, { value: number; estimated: number }>();
  const add = (from: string, to: string, gain: number, estimated: boolean) => {
    const n = diffDays(from, to);
    for (let i = 1; i <= n; i++) {
      const d = addDays(from, i);
      const x = days.get(d) ?? { value: 0, estimated: 0 };
      x.value += gain / n;
      if (estimated) x.estimated += gain / n;
      days.set(d, x);
    }
  };
  let start = "";
  for (const { released, total } of tracks) {
    if (!total.length) continue;
    const anchored = released && released <= total[0].date && diffDays(released, total[0].date) <= ANCHOR_DAYS;
    // 途中から記録が始まった大きな曲があると、それより前の合計は小さく見えすぎるので使わない
    if (!anchored && total[0].value > grand * 0.02 && total[0].date > start) start = total[0].date;
    const final = total[total.length - 1].value;
    let prev: { date: string; value: number } = anchored ? { date: addDays(released, -1), value: 0 } : total[0];
    let lastRate = 0;
    for (const p of total) {
      if (p.date <= prev.date || p.value === prev.value) continue;
      if (p.value < prev.value) {
        // 一時的に減っただけなら無視し、減ったまま戻らないときは、そこから数え直す
        if (final < prev.value) prev = p;
        continue;
      }
      const gap = diffDays(prev.date, p.date);
      add(prev.date, p.date, p.value - prev.value, gap > 3 || p.estimated);
      lastRate = (p.value - prev.value) / gap;
      prev = p;
    }
    const rest = diffDays(prev.date, end);
    if (rest > 0 && rest <= CARRY_DAYS) add(prev.date, end, lastRate * rest, true);
  }
  const until = addDays(end, -SETTLE_DAYS);
  return [...days]
    .filter(([date]) => date > start && date <= until)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, x]) => ({ date, value: Math.round(x.value), estimated: x.estimated > x.value * ESTIMATED_SHARE }));
}

/** 1曲の直近30日の再生数。end は取れた曲の中でいちばん新しい記録の日で、そこまで記録が続いていない曲は null */
export function recentPlays(track: TrackPlays, end: string): number | null {
  const last = track.total.at(-1)?.date;
  if (!last || diffDays(last, end) > CARRY_DAYS) return null;
  const days = dailyPlays([track]);
  const to = days.at(-1)?.date;
  return to ? days.filter((d) => d.date > addDays(to, -30)).reduce((s, d) => s + d.value, 0) : null;
}

/** 画面の表記（2026/12/16・2026年12月・2026年） */
export function bucketLabel(key: string, short = false) {
  const [y, m, d] = key.split("-");
  if (d) return short ? `${Number(m)}/${Number(d)}` : `${y}/${Number(m)}/${Number(d)}`;
  if (m) return short ? `${y.slice(2)}/${Number(m)}` : `${y}年${Number(m)}月`;
  return `${y}年`;
}
/** from の次から to までの、抜けのない並び */
export function keysBetween(from: string, to: string, unit: Unit): string[] {
  const out: string[] = [];
  for (let d = firstDay(from, unit); parseDate(d) <= parseDate(firstDay(to, unit)); d = unit === "day" ? addDays(d, 1) : addMonths(d, unit === "month" ? 1 : 12)) out.push(keyOf(d, unit));
  return out;
}
