"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { Modal, useToast } from "@/components/app/overlay";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

/** ポートフォリオを外部に公開する／やめる。公開中は URL を出す */
export function PublishBar({ artistId, publishedAt, origin }: { artistId: string; publishedAt?: string; origin: string }) {
  const { run, pending } = useAction();
  const toast = useToast();
  const [confirm, setConfirm] = useState<"on" | "off" | null>(null);
  const path = `/p/${encodeURIComponent(artistId)}`;
  const url = `${origin}${path}`;

  const set = (published: boolean) =>
    run(() => client.artists.setPortfolioPublished({ artistId, published }), published ? "公開しました" : "公開をやめました").then(() => setConfirm(null));

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast("URLをコピーしました");
    } catch {
      toast("コピーできませんでした。URLを選んでコピーしてください");
    }
  }

  return (
    <>
      {publishedAt ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <div className="min-w-0 flex-1 text-[13px]">
            <b className="text-emerald-800">外部に公開中</b>
            <span className="ml-2 text-[12px] text-slate-500">{publishedAt} から</span>
            <div className="mt-0.5 truncate font-mono text-[12.5px] text-slate-700">{url}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              URLをコピー
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={path} target="_blank" rel="noopener">
                公開ページを開く
              </a>
            </Button>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setConfirm("off")}>
              公開をやめる
            </Button>
          </div>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <div className="min-w-0 flex-1 text-[12.5px] text-slate-500">このポートフォリオを、ログインしなくても見られる1枚のページとして外部に公開できます。</div>
          <Button size="sm" disabled={pending} onClick={() => setConfirm("on")}>
            外部に公開する
          </Button>
        </div>
      )}

      {confirm && (
        <Modal
          open
          onClose={() => setConfirm(null)}
          title={confirm === "on" ? "ポートフォリオを外部に公開しますか？" : "公開をやめますか？"}
          footer={
            <>
              <span />
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setConfirm(null)}>
                  キャンセル
                </Button>
                <Button disabled={pending} onClick={() => set(confirm === "on")}>
                  {confirm === "on" ? "公開する" : "公開をやめる"}
                </Button>
              </div>
            </>
          }
        >
          {confirm === "on" ? (
            <div className="space-y-2 text-[13px] leading-relaxed">
              <p>URLを知っている人なら、誰でもログインせずに見られるようになります。</p>
              <p>
                <b>出るもの：</b>名前・活動内容・キャッチコピーと見た目・何のために音楽をやっているか・核・なりたい姿・大切にしていること・キーワード
              </p>
              <p>
                <b>出ないもの：</b>インタビューの要約、キャリアプラン、数字、企画、判断待ちなど、ほかの社内の情報
              </p>
              <p className="text-slate-500">公開したあとにポートフォリオを直すと、公開ページもすぐ変わります。本人に内容を確かめてから公開してください。</p>
            </div>
          ) : (
            <p className="text-[13px]">公開ページは見られなくなります（URLを開くと「見つかりません」になります）。あとでまた公開できます。</p>
          )}
        </Modal>
      )}
    </>
  );
}
