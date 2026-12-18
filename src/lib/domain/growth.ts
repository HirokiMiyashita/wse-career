import { parseDate, toISO } from "./calc";
import { addMonths } from "./metrics";

/**
 * 月間リスナーの目標の候補。
 * 似たアーティストが「いまの本人と同じ規模」になった月から、その後どれだけ増減したかを数え、
 * 下から1/4・真ん中・上から1/4を、堅実・標準・挑戦の3案にする。数字はすべてここで計算し、AI には作らせない。
 */

export interface Peer {
  id: number;
  name: string;
  /** 月（例: 2026-12）と、その月の最後の値。古い順 */
  months: { month: string; value: number }[];
}
export const SCENARIOS = [
  { key: "steady", label: "堅実", q: 0.25, hint: "似た人の4人に3人が届いた水準" },
  { key: "standard", label: "標準", q: 0.5, hint: "似た人の真ん中" },
  { key: "stretch", label: "挑戦", q: 0.75, hint: "似た人の上から4人に1人の水準" },
] as const;
export type ScenarioKey = (typeof SCENARIOS)[number]["key"];

/** この人数を下回る年は、比べた結果として使わない */
export const MIN_PEERS = 5;

export interface PathPoint {
  /** 例: 2027-12-31 */
  date: string;
  value: number;
}
/** 選んだ案。月ごとの目標は、ここと指標の目標値から計算する（monthlyTargets） */
export interface ListenersPath {
  scenario: ScenarioKey;
  base: PathPoint;
  /** 各年末の目標（最後が計画の期限） */
  points: PathPoint[];
  /** 比べた相手の名前と、年ごとに比べられた人数（あとから根拠を確かめるため） */
  basis: { peers: string[]; counts: number[]; computedAt: string };
  /** 期限の変更に合わせて引き直した（もとの案の形ではない） */
  retimed?: boolean;
}

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;

export type PeerStatus = "compared" | "above" | "below" | "recent";
export interface PeerGrowth {
  id: number;
  name: string;
  /** compared: 比べられた / above: 記録の最初から上回っていた / below: まだ届いていない / recent: 届いてから1年たっていない */
  status: PeerStatus;
  reached: string | null;
  latest: number | null;
  /** 届いた月を1としたときの、1年後・2年後…の倍率（記録がない年は null） */
  ratios: (number | null)[];
}

/** 1人について、level 人を初めて超えた月と、その後の年ごとの倍率 */
export function peerGrowth(peer: Peer, level: number, years: number): PeerGrowth {
  const latest = peer.months.at(-1)?.value ?? null;
  const i = peer.months.findIndex((m) => m.value >= level);
  const none = { id: peer.id, name: peer.name, latest, ratios: Array<null>(years).fill(null) };
  if (i < 0) return { ...none, status: "below", reached: null };
  if (i === 0) return { ...none, status: "above", reached: null };
  const start = peer.months[i];
  const at = new Map(peer.months.map((m) => [monthIndex(m.month), m.value]));
  // 超えた月に一気に伸びた人の倍率を大きく見積もらないよう、level ではなく超えた月の値で割る
  const ratios = none.ratios.map((_, y) => {
    const v = at.get(monthIndex(start.month) + (y + 1) * 12);
    return v === undefined ? null : v / start.value;
  });
  return { ...none, ratios, reached: start.month, status: ratios.every((r) => r === null) ? "recent" : "compared" };
}

/** 分位点（前後の値の間を直線でつなぐ） */
export function quantile(values: number[], q: number) {
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
}

/** きりのよい数（上から digits 桁） */
const roundPeople = (n: number, digits = 3) => {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(n, 1))) + 1 - digits);
  return Math.round(n / unit) * unit;
};

const monthsBetween = (a: string, b: string) => {
  const d = parseDate(a);
  const e = parseDate(b);
  return (e.getFullYear() - d.getFullYear()) * 12 + e.getMonth() - d.getMonth() + (e.getDate() - d.getDate()) / 30.4;
};

export interface Proposal {
  scenario: ScenarioKey;
  points: PathPoint[];
}
export interface Proposals {
  peers: PeerGrowth[];
  /** 1年後・2年後…に比べられた人数 */
  counts: number[];
  /** 人数が足りて、比べた結果を使えた年数。0 なら候補を出せない */
  reliableYears: number;
  proposals: Proposal[];
}

/** 3案を作る。from は始まりの日、horizonYear の年末が期限 */
export function propose(peers: Peer[], listeners: number, from: string, horizonYear: number): Proposals {
  const years = horizonYear - Number(from.slice(0, 4)) + 1;
  const growth = peers.map((p) => peerGrowth(p, listeners, years));
  // y 年後に比べる顔ぶれ：1年後は記録のある全員、2年後からは前の年と両方の記録がある人（同じ顔ぶれで前の年からの伸びを見る）
  const cohorts = Array.from({ length: years }, (_, y) => growth.filter((g) => g.ratios[y] != null && (y === 0 || g.ratios[y - 1] != null)));
  const counts = cohorts.map((c) => c.length);
  const short = counts.findIndex((n) => n < MIN_PEERS);
  const reliableYears = short < 0 ? years : short;
  if (listeners <= 0 || reliableYears === 0) return { peers: growth, counts, reliableYears: 0, proposals: [] };

  const proposals = SCENARIOS.map(({ key, q }) => {
    // knots[y] = y 年後の倍率。年ごとの伸びを掛け合わせて作る。
    // 年ごとに比べる顔ぶれが変わる（記録の短い人が抜ける）ので、y 年後の倍率をそのまま使うと前の年より下がることがある。
    // そこで 2年目からは、同じ顔ぶれの中で「y 年後の分位点 ÷ y-1 年後の分位点」を、その1年の伸びとする
    const yearGrowth = (y: number) => {
      const c = cohorts[y];
      const at = (k: number) => quantile(c.map((g) => g.ratios[k]!), q);
      return y === 0 ? at(0) : at(y) / at(y - 1);
    };
    const knots = [1];
    for (let y = 0; y < years; y++) {
      const prev = knots[y];
      // 比べられる人が足りない年は実績がないので、前の1年の半分の伸び率で延ばす（画面では推定と示す）
      const next = y < reliableYears ? prev * yearGrowth(y) : prev * Math.sqrt(prev / (knots[y - 1] ?? prev));
      // 目標なので、前の年より下げない
      knots.push(Math.max(prev, next));
    }
    const multiple = (m: number) => {
      const y = Math.min(Math.floor(m / 12), years - 1);
      return knots[y] * (knots[y + 1] / knots[y]) ** (m / 12 - y);
    };
    const points: PathPoint[] = [];
    for (let year = Number(from.slice(0, 4)); year <= horizonYear; year++) {
      const date = `${year}-12-31`;
      const m = monthsBetween(from, date);
      // 始めてすぐの年末は、目標を置いても意味がないので飛ばす
      if (m >= 2 || year === horizonYear) points.push({ date, value: roundPeople(listeners * multiple(m)) });
    }
    return { scenario: key, points };
  });
  return { peers: growth, counts, reliableYears, proposals };
}

/** 人が最終目標を直したとき、途中の年の目標も同じ割合で合わせる */
export function fitPath(base: PathPoint, points: PathPoint[], target: number): PathPoint[] {
  const last = points.at(-1);
  if (!last || last.value === target) return points;
  const span = last.value - base.value;
  const total = monthsBetween(base.date, last.date);
  return points.map((p) => {
    const share = p === last ? 1 : span > 0 ? (p.value - base.value) / span : monthsBetween(base.date, p.date) / total;
    return { date: p.date, value: p === last ? target : roundPeople(base.value + (target - base.value) * share) };
  });
}

/** 期限が変わったときに、始まりの人数と最終目標はそのままで、途中の年の目標を毎年同じ割合で増える形に引き直す */
export function retimePath(path: ListenersPath, year: number, target: number): ListenersPath {
  const { base } = path;
  const end = `${year}-12-31`;
  const total = monthsBetween(base.date, end);
  const points: PathPoint[] = [];
  for (let y = Number(base.date.slice(0, 4)); y <= year; y++) {
    const date = `${y}-12-31`;
    const m = monthsBetween(base.date, date);
    if (y === year) points.push({ date, value: target });
    else if (m >= 2) points.push({ date, value: roundPeople(base.value > 0 && target > 0 ? base.value * (target / base.value) ** (m / total) : base.value + ((target - base.value) * m) / total) });
  }
  return { ...path, points, retimed: true };
}

export interface MonthTarget {
  month: string;
  value: number;
  /** 前の月からの増減 */
  diff: number;
}

/** 月末ごとの目標。年末の目標の間を、毎月同じ割合で増えるようにつなぐ */
export function monthlyTargets(path: Pick<ListenersPath, "base" | "points">, target?: number): MonthTarget[] {
  const points = [path.base, ...(target === undefined ? path.points : fitPath(path.base, path.points, target))];
  const end = points[points.length - 1].date;
  const out: MonthTarget[] = [];
  let prev = path.base.value;
  for (let first = addMonths(`${path.base.date.slice(0, 7)}-01`, 1); first <= end; first = addMonths(first, 1)) {
    const d = parseDate(addMonths(first, 1));
    d.setDate(0);
    const date = toISO(d);
    const k = Math.max(1, points.findIndex((p) => p.date >= date));
    const [a, b] = [points[k - 1], points[k]];
    const t = monthsBetween(a.date, date) / monthsBetween(a.date, b.date);
    const exact = date === b.date ? b.value : a.value > 0 && b.value > 0 ? a.value * (b.value / a.value) ** t : a.value + (b.value - a.value) * t;
    const value = date === b.date ? b.value : roundPeople(exact, 4);
    out.push({ month: first.slice(0, 7), value, diff: value - prev });
    prev = value;
  }
  return out;
}
