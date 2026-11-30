import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export type ArtistLinkResult =
  | { ok: true; artistId: string; artistName: string; artistColor: string; createdBy: string | null; usedCount: number; expiresAt: string }
  | { ok: false; message: string };

/** 本人用のURLのトークンを確かめる（ログイン前に読むため管理用クライアントを使う） */
export async function findArtistLink(token: string): Promise<ArtistLinkResult> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { ok: false, message: "URLが正しくありません" };
  const { data } = await createAdminClient()
    .from("artist_links")
    .select("artist_id, created_by, expires_at, revoked_at, used_count, artists(name, color)")
    .eq("token", token)
    .maybeSingle();
  if (!data) return { ok: false, message: "URLが正しくありません" };
  if (data.revoked_at) return { ok: false, message: "このURLは使えなくなっています。WSの担当者に新しいURLを依頼してください" };
  if (data.used_count > 0) return { ok: false, message: "このURLはすでに登録に使われています（1つのURLで登録できるのは1人です）。登録済みの方はログインしてください。別の方が使う場合は、WSの担当者に新しいURLを依頼してください" };
  if (data.expires_at < new Date().toISOString()) return { ok: false, message: "このURLは有効期限が切れています。WSの担当者に新しいURLを依頼してください" };
  const artist = (Array.isArray(data.artists) ? data.artists[0] : data.artists) as { name: string; color: string } | null;
  return {
    ok: true,
    artistId: data.artist_id,
    artistName: artist?.name ?? "",
    artistColor: artist?.color ?? "#4338ca",
    createdBy: data.created_by,
    usedCount: data.used_count,
    expiresAt: data.expires_at,
  };
}
