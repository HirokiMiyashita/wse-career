"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createImplicitClient } from "@/lib/supabase/implicit";
import { findArtistLink } from "./link";

export type JoinState = { message: string } | null;

/** 本人用のURLから登録する：URLを使用済みにし、アーティストとして招待を作って登録する。確認メールのリンクで有効になる */
export async function joinWithLink(token: string, _prev: JoinState, formData: FormData): Promise<JoinState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { message: "メールアドレスの形式が正しくありません" };
  if (password.length < 8) return { message: "パスワードは8文字以上にしてください" };
  if (password !== formData.get("password2")) return { message: "確認用のパスワードが一致しません" };

  const link = await findArtistLink(token);
  if (!link.ok) return { message: link.message };
  // 表示名はアーティスト名で固定（本人が入力する必要はない）
  const name = link.artistName || email;

  const admin = createAdminClient();
  const { data: existing } = await admin.from("members").select("id").ilike("email", email).maybeSingle();
  if (existing) return { message: "このメールアドレスはすでに登録されています。下の「ログイン」から入ってください" };
  const { data: pending } = await admin.from("invitations").select("id").ilike("email", email).eq("status", "pending").maybeSingle();
  if (pending) return { message: "このメールアドレスには別の招待があります。届いているメールを確認するか、WSの担当者に確認してください" };

  // URL は1人1回まで：先に「使用済み」にしてから登録する（同時に2人が使っても1人しか通らない）
  const { data: claimed } = await admin.from("artist_links").update({ used_count: 1 }).eq("token", token).eq("used_count", 0).is("revoked_at", null).select("token");
  if (!claimed?.length) return { message: "このURLはすでに登録に使われています。別の方が使う場合は、WSの担当者に新しいURLを依頼してください" };
  const release = () => admin.from("artist_links").update({ used_count: 0 }).eq("token", token);

  // 登録は招待制（DB のトリガーが招待を確認する）なので、このURLの持ち主として招待を作る
  const { data: inv, error: invErr } = await admin.from("invitations").insert({ email, kind: "artist", artist_id: link.artistId, invited_by: link.createdBy }).select("id").single();
  if (invErr) {
    await release();
    return { message: `登録できませんでした：${invErr.message}` };
  }

  // メールアドレスの確認を必須にする：確認メールのリンクを開くと、自分のページに入れる
  // 確認メールのリンクは、登録したのと別のブラウザ（メールアプリから開いたブラウザなど）でも完了できる形にする
  const { data: signed, error: signErr } = await createImplicitClient().auth.signUp({ email, password, options: { emailRedirectTo: `${await siteOrigin()}/confirmed`, data: { via: "artist_link" } } });
  if (signErr || !signed.user || !signed.user.identities?.length) {
    await admin.from("invitations").delete().eq("id", inv.id);
    await release();
    return { message: signErr ? `登録できませんでした：${signErr.message}` : "このメールアドレスはすでに登録されています。下の「ログイン」から入ってください" };
  }
  // 表示名は先に保存しておき、確認メールのリンクを開いたときに有効にする（/confirmed）
  await admin.from("members").update({ display_name: name }).eq("id", signed.user.id);

  // 確認メールが不要な設定の場合は、そのまま有効にして自分のページへ
  if (signed.session) {
    const supabase = await createClient();
    await supabase.auth.setSession(signed.session);
    await supabase.rpc("complete_onboarding", { p_display_name: name });
    redirect("/me");
  }
  redirect(`/join/sent?email=${encodeURIComponent(email)}`);
}

async function siteOrigin() {
  return (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}
