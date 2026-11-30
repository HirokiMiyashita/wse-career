"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { joinWithLink, type JoinState } from "./actions";

export function JoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(joinWithLink.bind(null, token), null);
  return (
    <form action={action}>
      <CardContent className="flex flex-col gap-4">
        {state?.message && <p className="text-sm text-destructive">{state.message}</p>}
        <div className="grid gap-2">
          <Label htmlFor="name">表示名</Label>
          <Input id="name" name="name" required placeholder="例：サンプル太郎" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="email">メールアドレス</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">パスワード（8文字以上）</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password2">パスワード（確認）</Label>
          <Input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
        </div>
      </CardContent>
      <CardFooter className="mt-6 flex-col gap-2">
        <Button type="submit" className="h-11 w-full" disabled={pending}>
          {pending ? "登録しています…" : "登録する"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">登録すると確認メールが届きます。このURLで登録できるのは1人だけです。</p>
      </CardFooter>
    </form>
  );
}
