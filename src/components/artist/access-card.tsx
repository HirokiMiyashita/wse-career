"use client";

import { client } from "@/lib/orpc/client";
import { ymd } from "@/lib/domain/calc";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/app/overlay";
import { useAction } from "@/components/app/use-action";

export interface ArtistAccess {
  link: { token: string; expiresAt: string; usedCount: number } | null;
  members: { name: string; email: string; status: string }[];
}

/** 本人用のページ：本人に渡すURLの発行と、登録済みの本人アカウント */
export function AccessCard({ artistId, artistName, access, origin }: { artistId: string; artistName: string; access: ArtistAccess; origin: string }) {
  const { run, pending } = useAction();
  const toast = useToast();
  const url = access.link ? `${origin}/join/${access.link.token}` : "";
  const registered = access.members.filter((m) => m.status === "active");
  const waiting = access.members.filter((m) => m.status === "invited");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast("URLをコピーしました。本人に送ってください");
    } catch {
      toast("コピーできませんでした。URLを選択してコピーしてください");
    }
  }

  return (
    <section className="mb-4 rounded-xl border border-indigo-100 bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-60 flex-1">
          <b>本人用のページ</b>
          <div className="mt-0.5 text-[12.5px] text-slate-500">
            {artistName}さん本人が、スマホで自分のゴール・現在地・予定を確認し、必要なものを承認できるページです。下のURLを本人に送ると、メールアドレスとパスワードを決めて登録できます（確認メールのリンクを開くと使えるようになります）。URLは1人1回まで使えます。複数人で使う場合は、1人ずつ発行してください。
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant={access.link ? "outline" : "default"} disabled={pending} onClick={() => run(() => client.artists.issueLink({ artistId }), access.link ? "URLを発行し直しました（前のURLは使えなくなりました）" : "本人用のURLを発行しました")}>
            {access.link ? "発行し直す" : registered.length ? "次の人用のURLを発行" : "本人用のURLを発行"}
          </Button>
          {access.link && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => confirm("このURLを使えなくしますか？（登録済みの本人はそのまま使えます）") && run(() => client.artists.revokeLink({ artistId }), "URLを使えなくしました")}>
              無効にする
            </Button>
          )}
        </div>
      </div>
      {access.link && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2.5">
          <input readOnly value={url} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-md border bg-white px-2.5 py-1.5 font-mono text-[12.5px]" aria-label="本人用のURL" />
          <Button size="sm" onClick={copy}>
            コピー
          </Button>
          <span className="w-full text-[11.5px] text-indigo-800">
            {ymd(access.link.expiresAt.slice(0, 10))}まで有効 ・ 1人が登録すると使えなくなります ・ 本人以外に転送しないよう伝えてください
          </span>
        </div>
      )}
      <div className="mt-2.5 text-[12px] text-slate-600">
        登録済みの本人：{registered.length ? registered.map((m) => `${m.name}（${m.email}）`).join("、") : <span className="text-muted-foreground">まだいません</span>}
        {waiting.length > 0 && <span className="ml-2 text-amber-700">確認メール待ち：{waiting.map((m) => m.email).join("、")}</span>}
      </div>
    </section>
  );
}
