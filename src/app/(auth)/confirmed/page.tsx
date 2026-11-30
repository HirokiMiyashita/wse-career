"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { finishConfirmation } from "./actions";

/**
 * 確認メールのリンク先。トークンが URL の # 以降に付いてくるので、ここでログイン状態にする。
 * 登録したのと別のブラウザで開いても完了できる。
 */
export default function ConfirmedPage() {
  const router = useRouter();
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    (async () => {
      window.history.replaceState(null, "", window.location.pathname);
      if (!access_token || !refresh_token) {
        setFailed(hash.get("error_code") === "otp_expired" ? "リンクの有効期限が切れています。" : "リンクが正しくありません。");
        return;
      }
      const { error } = await createClient().auth.setSession({ access_token, refresh_token });
      if (error) return setFailed("確認できませんでした。");
      router.replace(await finishConfirmation());
    })();
  }, [router]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{failed ? "確認できませんでした" : "確認しています…"}</CardTitle>
        <CardDescription>
          {failed
            ? `${failed}ログイン画面から、確認メールを送り直せます。`
            : "メールアドレスの確認ができました。まもなく自分のページが開きます。"}
        </CardDescription>
      </CardHeader>
      {failed && (
        <CardFooter>
          <Button asChild className="w-full">
            <Link href="/login?next=/me">ログイン画面へ</Link>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
