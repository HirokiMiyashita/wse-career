import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./env";

/**
 * 確認メールの送信用クライアント（implicit フロー）。
 * 既定の PKCE フローは「登録したのと同じブラウザ」でしか確認を完了できないため、
 * 確認メールのリンクにトークンを含めて、どのブラウザで開いても完了できるようにする（/auth/confirmed で受け取る）。
 */
export function createImplicitClient() {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
