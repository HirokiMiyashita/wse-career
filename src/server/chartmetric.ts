import "server-only";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { addDays, today } from "@/lib/domain/calc";
import type { PlaylistEntry, PlaylistPlatform, RegionCount, Regions } from "@/lib/domain/audience";
import type { LatestNumbers, Release, TrackStat } from "@/lib/domain/chartmetric";
import type { Peer } from "@/lib/domain/growth";
import { addMonths, type MetricPoint } from "@/lib/domain/metrics";
import { recentPlays, type TrackPlays } from "@/lib/domain/trends";

/**
 * Chartmetric の API（アーティストの検索・月間リスナー・作品・似たアーティスト）。
 * 認証は CHARTMETRIC_REFRESH_TOKEN（サーバー専用）。1リクエストごとにクレジットを使うため、
 * 呼ぶのは、従業員が画面で操作したときだけ（定期実行はしない）。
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
  if (res.status === 429) {
    // 1秒あたりの上限に当たったときは、少し待って1回だけやり直す
    await new Promise((r) => setTimeout(r, 2000));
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

const ALBUM_LIMIT = 100;
const albumsResult = z.object({
  obj: z.array(z.object({ name: z.string().nullish(), release_date: z.string().nullish(), album_type: z.string().nullish(), num_track: z.coerce.number().nullish() })).nullable(),
});

/** リリース前後の変化を見る作品の範囲（月数） */
const RELEASE_MONTHS = 36;
const TYPE_RANK: Record<Release["type"], number> = { album: 2, ep: 1, single: 0 };

/**
 * EP・アルバムの数、直近1年に出した曲数と、最近の作品の一覧。
 * 同じ作品が配信元ごとに重複して登録されているため、同じ日に出たものは1作として数える。
 */
export async function fetchReleases(chartmetricId: number): Promise<Pick<LatestNumbers, "works" | "albums" | "releases"> & { list: Release[] }> {
  const { obj } = await get(`/artist/${chartmetricId}/albums?${new URLSearchParams({ isPrimary: "true", limit: String(ALBUM_LIMIT) })}`, albumsResult);
  const albums = obj ?? [];
  const byDate = new Map<string, Release>();
  const tracks = new Map<string, number>();
  const since = addMonths(today(), -12);
  albums.forEach((a) => {
    const date = a.release_date?.slice(0, 10);
    if (!date || date > today()) return;
    const type = a.album_type === "album" || a.album_type === "ep" ? a.album_type : "single";
    const known = byDate.get(date);
    if (!known || TYPE_RANK[type] > TYPE_RANK[known.type]) byDate.set(date, { title: a.name?.trim() || "（名前なし）", date, type });
    if (date >= since) tracks.set(date, Math.max(tracks.get(date) ?? 0, a.num_track ?? 1));
  });
  // 一覧の上限に達したときは、古い作品が漏れて少なく数えるので出さない
  const list = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  const count = (types: Release["type"][]) => (albums.length < ALBUM_LIMIT ? list.filter((r) => types.includes(r.type)).length : null);
  return { works: count(["album", "ep"]), albums: count(["album"]), releases: [...tracks.values()].reduce((s, n) => s + n, 0), list: list.filter((r) => r.date >= addMonths(today(), -RELEASE_MONTHS)) };
}

/** 「現在地」に使う数値（2リクエスト） */
export async function fetchCurrentNumbers(chartmetricId: number): Promise<LatestNumbers> {
  const [listeners, { works, albums, releases }] = await Promise.all([latestSpotifyListeners(chartmetricId), fetchReleases(chartmetricId)]);
  return { at: today(), listeners: listeners && { value: listeners.value, date: listeners.date }, works, albums, releases };
}

const PEER_LIMIT = 15;
const PEER_SINCE = "2019-01-01";
const PEER_PARALLEL = 4;
const relatedResult = z.object({ obj: z.array(z.object({ id: z.number(), name: z.string() })).nullable() });

/** 似たアーティストと、その月間リスナーの推移（月ごと）。最大で 1 + 15 リクエスト使う */
export async function fetchPeers(chartmetricId: number): Promise<Peer[]> {
  const { obj } = await get(`/artist/${chartmetricId}/relatedartists?${new URLSearchParams({ limit: String(PEER_LIMIT) })}`, relatedResult);
  const related = (obj ?? []).filter((a) => a.id !== chartmetricId).slice(0, PEER_LIMIT);
  const peers: Peer[] = [];
  for (let i = 0; i < related.length; i += PEER_PARALLEL) {
    const group = await Promise.all(
      related.slice(i, i + PEER_PARALLEL).map(async ({ id, name }) => {
        const { listeners = [] } = await fetchArtistStat(id, "spotify", PEER_SINCE);
        const lastOf = new Map(listeners.map((p) => [p.date.slice(0, 7), p.value]));
        return { id, name, months: [...lastOf].map(([month, value]) => ({ month, value })) };
      }),
    );
    peers.push(...group.filter((p) => p.months.length > 0));
  }
  return peers;
}

const TRACK_PAGE = 100;
const TRACK_PAGES_MAX = 4;
/** 再生数を合計する曲：累計の多い順と、直近1年に出た曲 */
const TOP_TRACKS = 15;
const NEW_TRACKS = 5;
const tracksResult = z.object({
  obj: z.array(z.object({ cm_track: z.number(), name: z.string().nullish(), release_dates: z.array(z.string()).nullish(), cm_statistics: z.object({ sp_streams: z.coerce.number().nullish() }).nullish() })).nullable(),
});
const streamsResult = z.object({ obj: z.array(z.object({ data: z.array(z.object({ value: z.coerce.number().nullable(), timestp: z.string(), interpolated: z.boolean().nullish() })) })).nullable() });

/** 曲名から（feat. …）などを除いて比べる。同じ曲が配信元ごとに別の曲として登録されているため */
const titleKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[(\[].*$/, "").replace(/\s/g, "");

/**
 * Spotify の再生数。アーティスト全体の合計は API にないため、主な曲の累計の推移を取る（曲の一覧 1〜4 + 最大20リクエスト）。
 * share は、取った曲が全曲の累計に占める割合（%）
 */
export async function fetchTrackPlays(chartmetricId: number, since: string): Promise<{ tracks: TrackPlays[]; stats: TrackStat[]; share: number }> {
  const all: { id: number; name: string; title: string; released: string | null; streams: number }[] = [];
  for (let page = 0; page < TRACK_PAGES_MAX; page++) {
    const { obj } = await get(`/artist/${chartmetricId}/tracks?${new URLSearchParams({ limit: String(TRACK_PAGE), offset: String(page * TRACK_PAGE) })}`, tracksResult);
    (obj ?? []).forEach((t) => {
      const streams = t.cm_statistics?.sp_streams ?? 0;
      if (streams > 0) all.push({ id: t.cm_track, name: t.name?.trim() || "（名前なし）", title: titleKey(t.name ?? ""), released: (t.release_dates ?? []).map((d) => d.slice(0, 10)).sort()[0] ?? null, streams });
    });
    if ((obj ?? []).length < TRACK_PAGE) break;
  }
  all.sort((a, b) => b.streams - a.streams);
  // 曲名が同じで再生数がほぼ同じものは、同じ曲の重複
  const unique = all.filter((t, i) => !all.slice(0, i).some((x) => x.id === t.id || (x.title === t.title && Math.abs(x.streams - t.streams) <= x.streams * 0.02)));
  const top = unique.slice(0, TOP_TRACKS);
  const yearAgo = addMonths(today(), -12);
  const picked = [...top, ...unique.slice(TOP_TRACKS).filter((t) => t.released && t.released >= yearAgo).slice(0, NEW_TRACKS)];
  const tracks: TrackPlays[] = [];
  for (let i = 0; i < picked.length; i += PEER_PARALLEL) {
    tracks.push(
      ...(await Promise.all(
        picked.slice(i, i + PEER_PARALLEL).map(async (t) => {
          const { obj } = await get(`/track/${t.id}/spotify/stats/most-history?${new URLSearchParams({ type: "streams", since, until: today() })}`, streamsResult);
          const total = (obj?.[0]?.data ?? []).flatMap((p) => (p.value === null ? [] : [{ date: p.timestp.slice(0, 10), value: p.value, estimated: Boolean(p.interpolated) }])).sort((a, b) => a.date.localeCompare(b.date));
          return { released: t.released, total };
        }),
      )),
    );
  }
  const sum = (xs: { streams: number }[]) => xs.reduce((s, t) => s + t.streams, 0);
  // 曲によって最後の記録の日が違うので、取れた中でいちばん新しい日を基準にする
  const end = tracks.flatMap((t) => t.total.at(-1)?.date ?? []).sort().at(-1);
  const stats = picked.map((t, i) => ({ id: t.id, title: t.name, released: t.released, total: t.streams, last30: end ? recentPlays(tracks[i], end) : null }));
  return { tracks, stats, share: unique.length ? Math.round((sum(picked) / sum(unique)) * 100) : 0 };
}

const CITY_LIMIT = 50;
const places = z.record(z.string(), z.array(z.object({ timestp: z.string(), code2: z.string().nullish(), listeners: z.coerce.number().nullable(), is_estimate: z.boolean().nullish() }))).nullish();
const regionsResult = z.object({ obj: z.object({ cities: places, countries: places }).nullable() });

/** リスナーの多い都市・国（1リクエスト $0.02）。値がなければ null */
export async function fetchRegions(chartmetricId: number): Promise<Regions | null> {
  const { obj } = await get(`/artist/${chartmetricId}/where-people-listen?${new URLSearchParams({ latest: "true", limit: String(CITY_LIMIT) })}`, regionsResult);
  const dates: string[] = [];
  const rows = (x: z.infer<typeof places>): RegionCount[] =>
    Object.entries(x ?? {}).flatMap(([name, points]) => {
      const p = points.at(-1);
      if (!p?.code2 || !p.listeners) return [];
      dates.push(p.timestp.slice(0, 10));
      return [{ name, code: p.code2, listeners: p.listeners, estimated: Boolean(p.is_estimate) }];
    });
  const cities = rows(obj?.cities);
  const countries = rows(obj?.countries);
  return dates.length ? { date: dates.sort().at(-1)!, cities, countries } : null;
}

const PLAYLIST_LIMIT = 100;
const PLAYLIST_MONTHS = 12;
/** 個人が作ったもの（indie）は数が多く、フォロワーが数人のものばかりなので除く */
const PLAYLIST_FLAGS: Record<PlaylistPlatform, Record<string, string>> = {
  spotify: { editorial: "true", editorialBrand: "true", newMusicFriday: "true", majorCurator: "true", popularIndie: "true", indie: "false", personalized: "false" },
  applemusic: { editorial: "true", majorCurator: "true", popularIndie: "true", indie: "false" },
};
const playlistsResult = z.object({
  obj: z.array(
    z.object({
      playlist: z.object({ id: z.coerce.number(), name: z.string().nullish(), curator_name: z.string().nullish(), owner_name: z.string().nullish(), editorial: z.boolean().nullish(), followers: z.coerce.number().nullish(), added_at: z.string().nullish() }),
      track: z.object({ name: z.string().nullish() }).nullish(),
    }),
  ).nullable(),
});

/** この1年に載り、いまも載っているプレイリスト（1リクエスト $0.02）。1曲ごとに返るので、プレイリストごとにまとめる */
export async function fetchPlaylists(chartmetricId: number, platform: PlaylistPlatform): Promise<Omit<PlaylistEntry, "foundAt">[]> {
  const q = new URLSearchParams({ since: addMonths(today(), -PLAYLIST_MONTHS), limit: String(PLAYLIST_LIMIT), ...PLAYLIST_FLAGS[platform] });
  const { obj } = await get(`/artist/${chartmetricId}/${platform}/current/playlists?${q}`, playlistsResult);
  const by = new Map<number, Omit<PlaylistEntry, "foundAt">>();
  (obj ?? []).forEach(({ playlist: p, track }) => {
    const addedAt = p.added_at?.slice(0, 10);
    if (!addedAt) return;
    const row = by.get(p.id) ?? { platform, id: p.id, name: p.name?.trim() || "（名前なし）", owner: p.curator_name ?? p.owner_name ?? "作り手不明", editorial: Boolean(p.editorial), followers: p.followers ?? null, addedAt, tracks: [] };
    const title = track?.name?.trim();
    if (title && !row.tracks.includes(title)) row.tracks.push(title);
    if (addedAt > row.addedAt) row.addedAt = addedAt;
    by.set(p.id, row);
  });
  return [...by.values()];
}
