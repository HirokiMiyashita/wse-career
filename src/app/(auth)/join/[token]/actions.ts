"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { findArtistLink } from "./link";

export type JoinState = { message: string } | null;

/** 本人用のURLから登録する：アーティストとして招待を作り、アカウントを作ってそのままログインする */
export async function joinWithLink(token: string, _prev: JoinState, formData: FormData): Promise<JoinState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!name) return { message: "表示名を入力してください" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { message: "メールアドレスの形式が正しくありません" };
  if (password.length < 8) return { message: "パスワードは8文字以上にしてください" };
  if (password !== formData.get("password2")) return { message: "確認用のパスワードが一致しません" };

  const link = await findArtistLink(token);
  if (!link.ok) return { message: link.message };

  const admin = createAdminClient();
  const { data: existing } = await admin.from("members").select("id").ilike("email", email).maybeSingle();
  if (existing) return { message: "このメールアドレスはすでに登録されています。下の「ログイン」から入ってください" };

  // 登録は招待制（DB のトリガーが招待を確認する）なので、このURLの持ち主として招待を作る
  const { data: pending } = await admin.from("invitations").select("id, kind, artist_id").ilike("email", email).eq("status", "pending").maybeSingle();
  let createdInvitation: string | null = null;
  if (pending) {
    if (pending.kind !== "artist" || pending.artist_id !== link.artistId) return { message: "このメールアドレスには別の招待があります。WSの担当者に確認してください" };
  } else {
    const { data: inv, error } = await admin.from("invitations").insert({ email, kind: "artist", artist_id: link.artistId, invited_by: link.createdBy }).select("id").single();
    if (error) return { message: `登録できませんでした：${error.message}` };
    createdInvitation = inv.id;
  }

  const { error: userErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (userErr) {
    if (createdInvitation) await admin.from("invitations").delete().eq("id", createdInvitation);
    return { message: userErr.code === "email_exists" ? "このメールアドレスはすでに登録されています。下の「ログイン」から入ってください" : `登録できませんでした：${userErr.message}` };
  }

  const supabase = await createClient();
  const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
  if (loginErr) return { message: `登録はできましたが、ログインできませんでした：${loginErr.message}` };
  const { error: onboardErr } = await supabase.rpc("complete_onboarding", { p_display_name: name });
  if (onboardErr) return { message: `登録はできましたが、表示名を保存できませんでした：${onboardErr.message}` };
  await admin.from("artist_links").update({ used_count: link.usedCount + 1 }).eq("token", token);
  redirect("/me");
}
