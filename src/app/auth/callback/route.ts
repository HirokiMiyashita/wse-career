import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * 確認メールのリンク → Supabase の検証 → ここに ?code=... 付きでリダイレクトされる。
 * code をセッションに交換してから next へ遷移する。
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const nextParam = searchParams.get("next") ?? "/dashboard";
  const next =
    nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // 本人用のURLから登録した人：表示名は登録時に保存済みなので、メールの確認ができた時点で有効にする
      const { data: m } = await supabase.from("members").select("status, display_name").eq("id", data.user.id).maybeSingle();
      if (m?.status === "invited" && m.display_name) await supabase.rpc("complete_onboarding", { p_display_name: m.display_name });
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/auth/error`);
}
