"use server";

import { createClient } from "@/lib/supabase/server";

/** 確認メールのリンクでログインしたあと：本人用URLから登録した人を有効にし、行き先を返す */
export async function finishConfirmation(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "/login";
  const { data: m } = await supabase.from("members").select("kind, status, display_name, artist_id").eq("id", user.id).maybeSingle();
  if (!m) return "/auth/error?reason=no_member";
  // アーティスト本人は登録時にパスワードを決めているので、表示名が空でもアーティスト名で有効にする
  let name: string = m.display_name;
  if (!name && m.kind === "artist" && m.artist_id) {
    const { data: a } = await supabase.from("artists").select("name").eq("id", m.artist_id).maybeSingle();
    name = a?.name ?? user.email ?? "";
  }
  if ((m.status === "invited" || !m.display_name) && name && (m.kind === "artist" || m.display_name)) {
    await supabase.rpc("complete_onboarding", { p_display_name: name });
  } else if (m.status === "invited" || !m.display_name) return "/welcome";
  return m.kind === "artist" ? "/me" : "/dashboard";
}
