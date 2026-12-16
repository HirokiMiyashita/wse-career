import "server-only";
import { ORPCError } from "@orpc/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, today } from "@/lib/domain/calc";
import { addMonths, METRICS, type MetricPoint, type MetricSeries } from "@/lib/domain/metrics";
import { releaseEffects, type Release, type ReleaseEffect } from "@/lib/domain/chartmetric";
import type { Artist } from "@/lib/domain/types";
import { dailyPlays, fillDaily, PLAYS, toTrend, type PlaysKey, type Trend } from "@/lib/domain/trends";
import { fetchArtistStat, fetchReleases, fetchTrackPlays } from "./chartmetric";
import { mutateArtist } from "./repo";

/** 一覧・表に使う月数（前年比のために2年分） */
const LIST_MONTHS = 24;
/** 取り込みを始める日。年ごとの推移も見られるように、Chartmetric にある分をすべて取る */
const SINCE = "2019-01-01";
/** Supabase が1回に返す・受け取る行数の上限に合わせる */
const CHUNK = 1000;

function fail(what: string, error: { message: string }): never {
  throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `${what}に失敗しました：${error.message}` });
}

/** 数字の履歴（既定は直近13か月と、その前年比のための分をあわせた25か月） */
export async function listMetrics(sb: SupabaseClient, artistId: string): Promise<MetricSeries[]> {
  const since = addMonths(today(), -(LIST_MONTHS + 1));
  return Promise.all(
    METRICS.map(async ({ key }) => {
      const { data, error } = await sb.from("artist_metrics").select("date, value, estimated").eq("artist_id", artistId).eq("metric", key).gte("date", since).order("date", { ascending: false }).limit(CHUNK);
      if (error) fail("数字の取得", error);
      return { key, points: (data as MetricPoint[]).reverse() };
    }),
  );
}

/** 日ごとの値をすべて（1回に返る行数に上限があるので、分けて読む） */
async function allPoints(sb: SupabaseClient, artistId: string, metric: string): Promise<MetricPoint[]> {
  const out: MetricPoint[] = [];
  for (;;) {
    const { data, error } = await sb.from("artist_metrics").select("date, value, estimated").eq("artist_id", artistId).eq("metric", metric).order("date").range(out.length, out.length + CHUNK - 1);
    if (error) fail("数字の取得", error);
    out.push(...(data as MetricPoint[]));
    if (data.length < CHUNK) return out;
  }
}

export interface Trends {
  listeners: Trend;
  plays: { key: PlaysKey; label: string; trend: Trend }[];
  /** リリース前後の変化（新しい順） */
  effects: ReleaseEffect[];
}
/** 月間リスナーと再生数の、日・月・年ごとの推移と、リリース前後の変化 */
export async function loadTrends(sb: SupabaseClient, artistId: string, releases: Release[] = []): Promise<Trends> {
  const [listeners, ...plays] = await Promise.all(["spotify_listeners", ...PLAYS.map((p) => p.key)].map((m) => allPoints(sb, artistId, m)));
  return { listeners: toTrend(listeners, "level"), plays: PLAYS.map((p, i) => ({ ...p, trend: toTrend(plays[i], "flow") })), effects: releaseEffects(releases, listeners, plays[PLAYS.findIndex((p) => p.key === "spotify_daily_streams")]) };
}

async function save(sb: SupabaseClient, artistId: string, metric: string, points: MetricPoint[]) {
  const rows = points.map((p) => ({ artist_id: artistId, metric, ...p }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await sb.from("artist_metrics").upsert(rows.slice(i, i + CHUNK));
    if (error) fail("数字の保存", error);
  }
  return rows.length;
}

/**
 * Chartmetric から取り込む（1リクエスト $0.01。サービスごとに1、作品の一覧に1、Spotify の再生数に最大24）。
 * 料金は期間の長さで変わらないので、毎回すべての期間を取り直し、あとから直された値も反映する。
 */
export async function syncMetrics(sb: SupabaseClient, artist: Artist): Promise<{ saved: number }> {
  const link = artist.plan.chartmetric;
  if (!link) throw new ORPCError("BAD_REQUEST", { message: "先に Chartmetric のアーティストを選んでください" });
  let saved = 0;
  let listeners: MetricPoint | undefined;
  for (const source of new Set(METRICS.map((m) => m.source))) {
    const stat = await fetchArtistStat(link.id, source, SINCE);
    for (const m of METRICS.filter((x) => x.source === source)) saved += await save(sb, artist.id, m.key, stat[m.field] ?? []);
    if (source === "spotify") listeners = stat.listeners?.findLast((p) => !p.estimated);
    if (source === "youtube_artist") saved += await save(sb, artist.id, "youtube_daily_views" satisfies PlaysKey, fillDaily(stat.daily_views ?? []));
  }
  const { list, ...counts } = await fetchReleases(link.id);
  const { tracks, stats, share } = await fetchTrackPlays(link.id, SINCE);
  saved += await save(sb, artist.id, "spotify_daily_streams" satisfies PlaysKey, dailyPlays(tracks));
  await mutateArtist(sb, artist.id, (a) => {
    if (a.plan.chartmetric?.id !== link.id) return;
    const at = today();
    const fresh = listeners && listeners.date >= addDays(at, -30) ? { value: listeners.value, date: listeners.date } : null;
    Object.assign(a.plan.chartmetric, { streams: { tracks: tracks.length, share }, latest: { at, listeners: fresh, ...counts }, releases: list, tracks: stats });
  });
  return { saved };
}

/** 別のアーティストに選び直したときに、前の数字が混ざらないように消す */
export async function clearMetrics(sb: SupabaseClient, artistId: string) {
  const { error } = await sb.from("artist_metrics").delete().eq("artist_id", artistId);
  if (error) fail("数字の削除", error);
}
