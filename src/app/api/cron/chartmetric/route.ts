import { createAdminClient } from "@/lib/supabase/admin";
import { syncMetrics } from "@/server/metrics";
import { listArtists } from "@/server/repo";

export const maxDuration = 300;

/**
 * 数字の定期取り込み。.github/workflows/chartmetric-sync.yml が週1回呼ぶ。
 * CRON_SECRET を知っている呼び出しだけを受け付ける。1人の失敗で、ほかの人の取り込みは止めない。
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET が設定されていません" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorized" }, { status: 401 });

  const sb = createAdminClient();
  const artists = (await listArtists(sb)).filter((a) => a.plan.chartmetric);
  const results = [];
  for (const a of artists) {
    try {
      results.push({ artistId: a.id, ...(await syncMetrics(sb, a)) });
    } catch (e) {
      console.error(`数字の取り込みに失敗（${a.id}）`, e);
      results.push({ artistId: a.id, error: e instanceof Error ? e.message : "失敗" });
    }
  }
  return Response.json({ results }, { status: results.some((r) => "error" in r) ? 500 : 200 });
}
