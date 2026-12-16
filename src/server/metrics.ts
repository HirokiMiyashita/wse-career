import "server-only";
import { ORPCError } from "@orpc/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, today } from "@/lib/domain/calc";
import { addMonths, METRICS, type MetricPoint, type MetricSeries } from "@/lib/domain/metrics";
import type { Artist } from "@/lib/domain/types";
import { fetchArtistStat } from "./chartmetric";

/** 初回にさかのぼる月数。前年比を1年分の推移で見られるように2年分とる */
const BACKFILL_MONTHS = 24;
/** 2回目以降、あとから直された値も拾うために重ねて取り直す日数 */
const OVERLAP_DAYS = 14;
/** Supabase が1回に返す・受け取る行数の上限に合わせる */
const CHUNK = 1000;

function fail(what: string, error: { message: string }): never {
  throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `${what}に失敗しました：${error.message}` });
}

/** 数字の履歴（既定は直近13か月と、その前年比のための分をあわせた25か月） */
export async function listMetrics(sb: SupabaseClient, artistId: string): Promise<MetricSeries[]> {
  const since = addMonths(today(), -(BACKFILL_MONTHS + 1));
  return Promise.all(
    METRICS.map(async ({ key }) => {
      const { data, error } = await sb.from("artist_metrics").select("date, value, estimated").eq("artist_id", artistId).eq("metric", key).gte("date", since).order("date", { ascending: false }).limit(CHUNK);
      if (error) fail("数字の取得", error);
      return { key, points: (data as MetricPoint[]).reverse() };
    }),
  );
}

async function latestDate(sb: SupabaseClient, artistId: string, metrics: string[]) {
  const dates = await Promise.all(
    metrics.map(async (m) => {
      const { data, error } = await sb.from("artist_metrics").select("date").eq("artist_id", artistId).eq("metric", m).order("date", { ascending: false }).limit(1);
      if (error) fail("数字の取得", error);
      return (data[0]?.date as string | undefined) ?? null;
    }),
  );
  // まだ1件もない数字があれば、初回としてさかのぼる
  return dates.some((d) => d === null) ? null : (dates as string[]).sort()[0];
}

/** Chartmetric から取り込む。サービスごとに1リクエスト（$0.01）使う */
export async function syncMetrics(sb: SupabaseClient, artist: Artist): Promise<{ saved: number }> {
  const link = artist.plan.chartmetric;
  if (!link) throw new ORPCError("BAD_REQUEST", { message: "先に Chartmetric のアーティストを選んでください" });
  let saved = 0;
  for (const source of new Set(METRICS.map((m) => m.source))) {
    const metrics = METRICS.filter((m) => m.source === source);
    const last = await latestDate(sb, artist.id, metrics.map((m) => m.key));
    const since = last ? addDays(last, -OVERLAP_DAYS) : addMonths(today(), -BACKFILL_MONTHS);
    const stat = await fetchArtistStat(link.id, source, since);
    const rows = metrics.flatMap((m) => (stat[m.field] ?? []).map((p) => ({ artist_id: artist.id, metric: m.key, ...p })));
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await sb.from("artist_metrics").upsert(rows.slice(i, i + CHUNK));
      if (error) fail("数字の保存", error);
    }
    saved += rows.length;
  }
  return { saved };
}

/** 別のアーティストに選び直したときに、前の数字が混ざらないように消す */
export async function clearMetrics(sb: SupabaseClient, artistId: string) {
  const { error } = await sb.from("artist_metrics").delete().eq("artist_id", artistId);
  if (error) fail("数字の削除", error);
}
