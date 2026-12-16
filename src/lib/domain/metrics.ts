import { parseDate, toISO } from "./calc";

/** 取り込む数字。source と field は Chartmetric の /artist/{id}/stat/{source} の指定 */
export const METRICS = [
  { key: "spotify_listeners", label: "Spotify 月間リスナー", unit: "人", source: "spotify", field: "listeners" },
  { key: "spotify_followers", label: "Spotify フォロワー", unit: "人", source: "spotify", field: "followers" },
  { key: "instagram_followers", label: "Instagram フォロワー", unit: "人", source: "instagram", field: "followers" },
  { key: "tiktok_followers", label: "TikTok フォロワー", unit: "人", source: "tiktok", field: "followers" },
  { key: "youtube_monthly_views", label: "YouTube 月間再生数", unit: "回", source: "youtube_artist", field: "monthly_views" },
] as const;
export type MetricKey = (typeof METRICS)[number]["key"];

export interface MetricPoint {
  date: string;
  value: number;
  /** Chartmetric が前後の値から推定で埋めた日 */
  estimated: boolean;
}
export interface MetricSeries {
  key: MetricKey;
  /** 日付の古い順 */
  points: MetricPoint[];
}

/** n か月ずらす。月末は、ずらした先の月末に合わせる（3/31 の1か月前 → 2/28） */
export function addMonths(s: string, n: number) {
  const d = parseDate(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toISO(d);
}

/** その日までで一番新しい値。maxGap 日より古い値しかなければ null（離れた日の値と比べないため） */
export function valueOn(points: MetricPoint[], date: string, maxGap = 10): MetricPoint | null {
  const p = points.findLast((x) => x.date <= date);
  if (!p || (parseDate(date).getTime() - parseDate(p.date).getTime()) / 864e5 > maxGap) return null;
  return p;
}

export interface Comparison {
  from: MetricPoint;
  diff: number;
  /** 増減の割合（%）。元が 0 のときは null */
  pct: number | null;
}

/** 最新の値を、months か月前の値と比べる */
export function compare(points: MetricPoint[], months: number): Comparison | null {
  const last = points.at(-1);
  const from = last && valueOn(points, addMonths(last.date, -months));
  return last && from ? change(from, last) : null;
}
const change = (from: MetricPoint, to: MetricPoint): Comparison => ({ from, diff: to.value - from.value, pct: from.value ? ((to.value - from.value) / from.value) * 100 : null });

export interface MonthRow {
  /** 例: 2026-12 */
  month: string;
  point: MetricPoint;
  mom: Comparison | null;
  yoy: Comparison | null;
}

/** 月ごとの最後の値と、前月・前年同月との比較（新しい月から） */
export function monthly(points: MetricPoint[], count = 12): MonthRow[] {
  const lastOf = new Map<string, MetricPoint>();
  points.forEach((p) => lastOf.set(p.date.slice(0, 7), p));
  return [...lastOf.entries()]
    .slice(-count)
    .reverse()
    .map(([month, point]) => {
      const against = (months: number) => {
        const from = valueOn(points, addMonths(point.date, -months));
        return from ? change(from, point) : null;
      };
      return { month, point, mom: against(1), yoy: against(12) };
    });
}
