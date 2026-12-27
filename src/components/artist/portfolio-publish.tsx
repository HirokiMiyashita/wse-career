"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { Modal, useToast } from "@/components/app/overlay";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { PORTFOLIO_SHOW_KEYS, type PortfolioShow } from "@/lib/domain/types";

type ShowKey = (typeof PORTFOLIO_SHOW_KEYS)[number];

/** ポートフォリオを外部に公開する／やめる。公開中は URL を出す */
export function PublishBar({ artistId, publishedAt, origin, unconfirmed = [] }: { artistId: string; publishedAt?: string; origin: string; unconfirmed?: string[] }) {
  const guess = unconfirmed.length ? `AIが推測で埋めた項目が${unconfirmed.length}件、まだ本人に確かめられていません（${unconfirmed.join("、")}）。` : "";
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
            {guess && <div className="mt-1 text-[12px] font-semibold text-amber-700">{guess}公開ページにそのまま出ています。下の「もとになったインタビュー」で確かめてください。</div>}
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
                  {confirm === "on" ? (guess ? "確かめずに公開する" : "公開する") : "公開をやめる"}
                </Button>
              </div>
            </>
          }
        >
          {confirm === "on" ? (
            <div className="space-y-2 text-[13px] leading-relaxed">
              {guess && (
                <p className="rounded-lg bg-amber-50 px-3 py-2.5 font-semibold text-amber-900">
                  {guess}このまま公開すると、推測の内容が本人の言葉として外に出ます。先に本人に確かめるか、内容を直してください。
                </p>
              )}
              <p>URLを知っている人なら、誰でもログインせずに見られるようになります。</p>
              <p>
                <b>出るもの：</b>名前・活動内容・キャッチコピーと見た目・何のために音楽をやっているか・核・なりたい姿・大切にしていること・キーワード、載せると決めた Chartmetric の情報（月間リスナー・再生数・作品・プレイリスト）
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

/** Chartmetric から取り込んだものを、ポートフォリオに載せるかどうか（どれも初めはオフ） */
export function ShowPanel({ artistId, show, counts, asOf }: { artistId: string; show?: PortfolioShow; counts: Record<ShowKey, number>; asOf?: string }) {
  const { run, pending } = useAction();
  // 押したらすぐ切り替える（保存に失敗したら戻す）
  const [cur, setCur] = useState<Record<ShowKey, boolean>>(() => Object.fromEntries(PORTFOLIO_SHOW_KEYS.map((k) => [k, !!show?.[k]])) as Record<ShowKey, boolean>);
  async function toggle(key: ShowKey) {
    const prev = cur;
    const next = { ...cur, [key]: !cur[key] };
    setCur(next);
    if ((await run(() => client.artists.setPortfolioShow({ artistId, show: next }), "載せる項目を保存しました")) === undefined) setCur(prev);
  }
  const n = counts;
  const items: { key: ShowKey; label: string; detail: string }[] = [
    { key: "listeners", label: "月間リスナー", detail: n.listeners ? "Spotify の月間リスナー（取り込んだ時点の値）" : "取り込んだ値がありません" },
    { key: "streams", label: "よく聴かれている曲", detail: n.streams ? `累計再生数の多い曲 ${Math.min(n.streams, 5)}曲と再生数` : "取り込んだ曲がありません" },
    { key: "releases", label: "作品の一覧", detail: n.releases ? `直近の作品 ${Math.min(n.releases, 12)}件（曲名・発売日・種類）` : "取り込んだ作品がありません" },
    { key: "playlists", label: "プレイリストへの選出", detail: n.playlists ? `${Math.min(n.playlists, 12)}件（プレイリスト名・サービス・載った曲）` : "載っているプレイリストがありません" },
  ];
  return (
    <div className="mb-4 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="text-[13px]">Chartmetric の情報を載せる</b>
        <span className="text-[11.5px] text-slate-500">{asOf ? `${asOf} に取り込んだもの。` : ""}自動では更新されません</span>
      </div>
      <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {items.map((it) => (
          <label key={it.key} className={`flex items-start gap-2 text-[13px] ${n[it.key] ? "cursor-pointer" : "opacity-50"}`}>
            <input type="checkbox" className="mt-[3px] size-4 accent-primary" checked={cur[it.key]} disabled={pending || (!n[it.key] && !cur[it.key])} onChange={() => toggle(it.key)} />
            <span>
              <span className="font-semibold">{it.label}</span>
              <span className="block text-[11.5px] text-slate-500">{it.detail}</span>
            </span>
          </label>
        ))}
      </div>
      {(cur.listeners || cur.streams) && <p className="mt-2 text-[11.5px] text-amber-700">数字は Chartmetric のデータです。外部に公開してよいかは Chartmetric の規約上はっきりしないため、気になる場合は事前に確認してください。</p>}
    </div>
  );
}
