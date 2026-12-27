import { addDays, diffDays, fmt, formatKpi, formatNow, ymd } from "./calc";
import type { MetricPoint } from "./metrics";
import { isListenersKpi, type CareerPlan, type Kpi, type PillarKey, type Project } from "./types";

/** Chartmetric から取り込んだ作品・曲・最新の値と、そこから出す計算（柱への反映の候補、リリース前後の変化、曲ごとの再生数） */

export interface Release {
  title: string;
  date: string;
  type: "album" | "ep" | "single";
}
export interface LatestNumbers {
  /** 取り込んだ日 */
  at: string;
  listeners: { value: number; date: string } | null;
  /** EP・アルバムの数。一覧の上限に達して数えきれないときは null */
  works: number | null;
  albums: number | null;
  /** 直近1年に出した曲数 */
  releases: number;
}
export interface TrackStat {
  id: number;
  title: string;
  released: string | null;
  /** 累計の再生数 */
  total: number;
  /** 直近30日の再生数。記録が止まっている曲は null */
  last30: number | null;
}
export const RELEASE_LABEL: Record<Release["type"], string> = { album: "アルバム", ep: "EP", single: "シングル" };
/** 直近30日の再生数が多い順 */
export const topTracks = (tracks: TrackStat[] = []) => [...tracks].sort((a, b) => (b.last30 ?? -1) - (a.last30 ?? -1) || b.total - a.total);
type Link = Pick<NonNullable<CareerPlan["chartmetric"]>, "latest" | "tracks">;

/** 「月10万再生を超える曲」のような指標の、基準の再生数 */
export function playsThreshold(label: string): number | null {
  const m = label.normalize("NFKC").match(/月(?:間)?([\d,.]+)(万)?回?再生/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? 10000 : 1);
  return n > 0 ? n : null;
}

/** この指標に入れられる Chartmetric の値。対応するものがなければ null */
export function chartmetricValue(k: Pick<Kpi, "label" | "unit">, link: Link | undefined): { value: number; date: string } | null {
  const latest = link?.latest;
  if (!latest) return null;
  const at = (value: number | null) => (value === null ? null : { value, date: latest.at });
  if (isListenersKpi(k)) return latest.listeners;
  if (k.unit === "曲" && k.label.includes("リリース曲数")) return at(latest.releases);
  if (k.unit === "曲" && link.tracks?.some((t) => t.last30 !== null)) {
    const min = playsThreshold(k.label);
    if (min !== null) return at((link.tracks ?? []).filter((t) => (t.last30 ?? 0) >= min).length);
  }
  if (k.unit !== "作") return null;
  // 「フルアルバム」はアルバムだけ、「EP・アルバム」は両方を数える
  if (/EP/i.test(k.label.normalize("NFKC"))) return k.label.includes("アルバム") ? at(latest.works) : null;
  return k.label.includes("アルバム") ? at(latest.albums) : null;
}

export interface KpiUpdate {
  pillarId: PillarKey;
  pillar: string;
  label: string;
  from: string;
  to: string;
  value: number;
  date: string;
  /** いまの値より減る */
  down: boolean;
  /** 値の出どころの説明（Chartmetric 以外から出した案に付ける） */
  note?: string;
  /** 人が選ぶまで反映の対象にしない（一部の合計など、そのままでは確かでない案） */
  manual?: boolean;
}
/** 柱の「いま」と Chartmetric の値が違う指標（反映するかは人が決める） */
export function kpiUpdates(plan: CareerPlan): KpiUpdate[] {
  return plan.pillars.flatMap((p) =>
    p.kpis.flatMap((k) => {
      const v = chartmetricValue(k, plan.chartmetric);
      if (!v || (!k.unset && v.value === k.now)) return [];
      return [{ pillarId: p.id, pillar: p.name, label: k.label, from: formatNow(k), to: formatKpi(v.value, k.unit), value: v.value, date: v.date, down: !k.unset && v.value < k.now }];
    }),
  );
}

/* ---------- リリース前後の変化 ---------- */

/** 月間リスナーが直近28日の数なので、前後も28日で比べる */
export const EFFECT_DAYS = 28;
export interface ReleaseEffect extends Release {
  /** 発売の前日までと、発売日からの28日。データが足りないものは null */
  listeners: { before: number; after: number } | null;
  plays: { before: number; after: number } | null;
  /** 前後28日に出た、別の作品 */
  overlaps: string[];
  /** 比べられるようになる日（まだ28日たっていないか、その後の数字を取り込んでいない） */
  readyOn: string | null;
}

/** 発売前後28日の変化。ほかの要因も含むので、リリースの効果とは言い切れない */
export function releaseEffects(releases: Release[], listeners: MetricPoint[], plays: MetricPoint[]): ReleaseEffect[] {
  const level = new Map(listeners.map((p) => [p.date, p.value]));
  const flow = new Map(plays.map((p) => [p.date, p.value]));
  const last = listeners.at(-1)?.date;
  // ぴったりの日に値がないときは、3日前までの値を使う
  const at = (date: string) => [0, 1, 2, 3].map((n) => level.get(addDays(date, -n))).find((v) => v !== undefined) ?? null;
  const sum = (from: string) => {
    const xs = Array.from({ length: EFFECT_DAYS }, (_, i) => flow.get(addDays(from, i)));
    return xs.every((v) => v !== undefined) ? xs.reduce<number>((s, v) => s + v!, 0) : null;
  };
  const pair = (before: number | null, after: number | null) => (before === null || after === null ? null : { before, after });
  return releases.flatMap((r) => {
    const end = addDays(r.date, EFFECT_DAYS - 1);
    const readyOn = !last || last < end ? addDays(end, 1) : null;
    const l = readyOn ? null : pair(at(addDays(r.date, -1)), at(end));
    const p = readyOn ? null : pair(sum(addDays(r.date, -EFFECT_DAYS)), sum(r.date));
    if (!readyOn && !l && !p) return [];
    return [{ ...r, listeners: l, plays: p, readyOn, overlaps: releases.filter((x) => x !== r && Math.abs(diffDays(x.date, r.date)) < EFFECT_DAYS).map((x) => x.title) }];
  });
}

const change = (x: { before: number; after: number }, unit: string) => {
  const d = x.after - x.before;
  return `${fmt(x.before)}${unit} → ${fmt(x.after)}${unit}（${d >= 0 ? "+" : "−"}${fmt(Math.abs(d))}${unit}${x.before > 0 ? `、${d >= 0 ? "+" : "−"}${((Math.abs(d) / x.before) * 100).toFixed(1)}%` : ""}）`;
};
/** 文章での表し方（ナレッジ・AI に渡す文） */
export function effectText(e: ReleaseEffect): string {
  if (e.readyOn) return `${ymd(e.readyOn)} 以降に数字を取り込むと比べられます`;
  return [e.listeners && `月間リスナー ${change(e.listeners, "人")}`, e.plays && `Spotify の主な曲の再生数 ${change(e.plays, "回")}`].filter(Boolean).join("、");
}

/** この企画で出した作品（発売・配信の予定日の前後7日に出たもの） */
export function projectEffects(p: Project, effects: ReleaseEffect[]): ReleaseEffect[] {
  const dates = p.milestones.filter((m) => /配信|発売|リリース(?!パーティー)/.test(m.label) && !/チケット/.test(m.label)).map((m) => m.date);
  return effects.filter((e) => dates.some((d) => Math.abs(diffDays(d, e.date)) <= 7));
}

/* ---------- いまのリスナー数 ---------- */

export interface Audience {
  value: number;
  /** 何日時点か。手で入れた値のときは null */
  date: string | null;
  /** 月末の値が3か月以上続けて減っている */
  falling: { months: number; from: number } | null;
}
const FALLING_MONTHS = 3;
/** 計画の現実味を見るための、いまの月間リスナー。取り込んだ推移がなければ、柱の値を使う */
export function currentAudience(plan: CareerPlan, months: { key: string; value: number }[], last: string | null): Audience | null {
  const now = months.at(-1);
  if (now && last) {
    let n = 0;
    while (n + 1 < months.length && months[months.length - 1 - n].value < months[months.length - 2 - n].value) n++;
    return { value: now.value, date: last, falling: n >= FALLING_MONTHS ? { months: n, from: months[months.length - 1 - n].value } : null };
  }
  const k = plan.pillars.flatMap((p) => p.kpis).find(isListenersKpi);
  return k && !k.unset && k.now > 0 ? { value: k.now, date: null, falling: null } : null;
}
