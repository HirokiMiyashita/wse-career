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
                <b>出るもの：</b>名前・活動内容・キャッチコピーと見た目・何のために音楽をやっているか・核・なりたい姿・大切にしていること・キーワード、載せると決めた作品の一覧・プレイリスト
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

/** Chartmetric から取り込んだ作品の一覧・プレイリストを、ポートフォリオに載せるかどうか */
export function ShowPanel({ artistId, show, releases, playlists, asOf }: { artistId: string; show?: { releases?: boolean; playlists?: boolean }; releases: number; playlists: number; asOf?: string }) {
  const { run, pending } = useAction();
  // 押したらすぐ切り替える（保存に失敗したら戻す）
  const [cur, setCur] = useState({ releases: !!show?.releases, playlists: !!show?.playlists });
  async function toggle(key: "releases" | "playlists") {
    const prev = cur;
    const next = { ...cur, [key]: !cur[key] };
    setCur(next);
    if ((await run(() => client.artists.setPortfolioShow({ artistId, ...next }), "載せる項目を保存しました")) === undefined) setCur(prev);
  }
  const items = [
    { key: "releases" as const, label: "作品の一覧", detail: releases ? `直近の作品 ${Math.min(releases, 12)}件（曲名・発売日・種類）` : "取り込んだ作品がありません", n: releases },
    { key: "playlists" as const, label: "プレイリストへの選出", detail: playlists ? `${Math.min(playlists, 12)}件（プレイリスト名・サービス・載った曲）` : "載っているプレイリストがありません", n: playlists },
  ];
  return (
    <div className="mb-4 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="text-[13px]">Chartmetric の情報を載せる</b>
        <span className="text-[11.5px] text-slate-500">{asOf ? `${asOf} に取り込んだもの` : ""}・再生数やフォロワー数などの数字は載せません</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {items.map((it) => (
          <label key={it.key} className={`flex items-start gap-2 text-[13px] ${it.n ? "cursor-pointer" : "opacity-50"}`}>
            <input type="checkbox" className="mt-[3px] size-4 accent-primary" checked={cur[it.key]} disabled={pending || (!it.n && !cur[it.key])} onChange={() => toggle(it.key)} />
            <span>
              <span className="font-semibold">{it.label}</span>
              <span className="block text-[11.5px] text-slate-500">{it.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
