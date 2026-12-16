import "server-only";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { addDays, today } from "@/lib/domain/calc";
import type { MetricPoint } from "@/lib/domain/metrics";

/**
 * Chartmetric の API（アーティストの検索・月間リスナー）。
 * 認証は CHARTMETRIC_REFRESH_TOKEN（サーバー専用）。1リクエストごとにクレジットを使うため、
 * 呼ぶのは、従業員が画面でボタンを押したときと、週1回の定期取り込み（src/server/metrics.ts）だけ。
 */

const BASE = "https://api.chartmetric.com/api";
const TIMEOUT_MS = 15_000;

let cached: { token: string; expiresAt: number } | null = null;

async function request(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ORPCError("BAD_GATEWAY", { message: "Chartmetric に接続できませんでした。時間をおいてもう一度試してください" });
  }
}

/** 一時的なアクセストークン（1時間）。期限の1分前まで使い回す */
async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const refreshtoken = process.env.CHARTMETRIC_REFRESH_TOKEN;
  if (!refreshtoken) throw new ORPCError("PRECONDITION_FAILED", { message: "Chartmetric を使う設定がありません（サーバーに CHARTMETRIC_REFRESH_TOKEN を設定してください）" });
  const res = await request("/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshtoken }) });
  const body = z.object({ token: z.string(), expires_in: z.number() }).safeParse(await res.json().catch(() => null));
  if (!res.ok || !body.success) throw new ORPCError("BAD_GATEWAY", { message: "Chartmetric の認証に失敗しました。トークンが有効か確認してください" });
  cached = { token: body.data.token, expiresAt: Date.now() + (body.data.expires_in - 60) * 1000 };
  return cached.token;
}

async function get<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  const call = async () => request(path, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  let res = await call();
  if (res.status === 401) {
    // 期限の前に無効になったときは、取り直して1回だけやり直す
    cached = null;
    res = await call();
  }
  if (!res.ok) {
    const message =
      res.status === 402
        ? "Chartmetric のクレジットが足りません。開発者画面で残高を確認してください"
        : res.status === 429
          ? "Chartmetric の利用回数の上限に達しました。少し待ってからもう一度試してください"
          : `Chartmetric からデータを取得できませんでした（${res.status}）`;
    throw new ORPCError("BAD_GATEWAY", { message });
  }
  const body = schema.safeParse(await res.json().catch(() => null));
  if (!body.success) throw new ORPCError("BAD_GATEWAY", { message: "Chartmetric の結果を読み取れませんでした" });
  return body.data;
}

const searchResult = z.object({
  obj: z.object({
    artists: z.array(z.object({ id: z.number(), name: z.string(), image_url: z.string().nullish(), sp_monthly_listeners: z.number().nullish() })).default([]),
  }),
});

/** 名前で検索する。同名の別人がいるため、決めずに候補を返す */
export async function searchChartmetricArtists(q: string) {
  const r = await get(`/search?${new URLSearchParams({ q, type: "artists", limit: "8" })}`, searchResult);
  return r.obj.artists.map((a) => ({ id: a.id, name: a.name, imageUrl: a.image_url ?? null, listeners: a.sp_monthly_listeners ?? null }));
}

const statPoints = z.array(z.object({ value: z.coerce.number().nullable(), timestp: z.string(), interpolated: z.boolean().nullish(), is_interpolated: z.boolean().nullish(), extrapolated: z.boolean().nullish() }));
const statResult = z.object({ obj: z.record(z.string(), z.unknown()).nullable() });

/**
 * ファン数・再生数などの日ごとの推移。項目名 → 日付の古い順の値。
 * Chartmetric が前後から推定で埋めた日は estimated にする。
 */
export async function fetchArtistStat(chartmetricId: number, source: string, since: string): Promise<Record<string, MetricPoint[]>> {
  const r = await get(`/artist/${chartmetricId}/stat/${source}?${new URLSearchParams({ since, until: today() })}`, statResult);
  const out: Record<string, MetricPoint[]> = {};
  for (const [field, raw] of Object.entries(r.obj ?? {})) {
    const parsed = statPoints.safeParse(raw);
    if (!parsed.success) continue;
    // 同じ日に複数あれば後の値を使う
    const byDate = new Map<string, MetricPoint>();
    parsed.data.forEach((p) => {
      if (p.value === null) return;
      const date = p.timestp.slice(0, 10);
      byDate.set(date, { date, value: p.value, estimated: Boolean(p.interpolated || p.is_interpolated || p.extrapolated) });
    });
    out[field] = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  return out;
}

/** Spotify の月間リスナーの最新値。30日以内に値がなければ null */
export async function latestSpotifyListeners(chartmetricId: number) {
  const { listeners = [] } = await fetchArtistStat(chartmetricId, "spotify", addDays(today(), -30));
  return listeners.findLast((p) => !p.estimated) ?? null;
}
