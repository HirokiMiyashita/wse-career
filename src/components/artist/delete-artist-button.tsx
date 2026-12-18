"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { client } from "@/lib/orpc/client";
import { Modal, useToast } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { Button } from "@/components/ui/button";

type Impact = Awaited<ReturnType<typeof client.artists.removalImpact>>;

/** アーティストの削除（管理者のみ）。関係するデータもすべて消えるので、名前を入れてもらってから消す */
export function DeleteArtistButton({ artistId, name }: { artistId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setOpen(true)}>
        削除
      </Button>
      {open && <DeleteArtistDialog artistId={artistId} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function DeleteArtistDialog({ artistId, name, onClose }: { artistId: string; name: string; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [impact, setImpact] = useState<Impact | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    client.artists
      .removalImpact({ artistId })
      .then(setImpact)
      .catch((e) => setLoadError(e instanceof Error ? e.message : "件数を確認できませんでした"));
  }, [artistId]);

  const matched = typed.trim() === name.trim();

  async function remove() {
    setDeleting(true);
    try {
      const r = await client.artists.remove({ artistId, confirmName: typed });
      toast(r.failedAccounts ? `「${r.name}」を削除しました。本人のログインアカウントのうち${r.failedAccounts}件は消せなかったので、管理者に連絡してください` : `「${r.name}」を削除しました`);
      router.push("/dashboard");
      router.refresh();
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "削除できませんでした"}`);
      setDeleting(false);
    }
  }

  const rows: [string, number | undefined][] = [
    ["企画（タスク・予算・振り返りを含む）", impact?.projects],
    ["判断待ち", impact?.approvals],
    ["楽曲", impact?.songs],
    ["案件", impact?.deals],
    ["ナレッジ", impact?.knowledge],
    ["本人のログインアカウント", impact?.members],
    ["招待", impact?.invitations],
  ];

  return (
    <Modal
      open
      onClose={deleting ? () => {} : onClose}
      title={`「${name}」を削除しますか？`}
      sub="削除すると元に戻せません"
      footer={
        <>
          <Button variant="outline" disabled={deleting} onClick={onClose}>
            やめる
          </Button>
          <Button variant="destructive" disabled={!matched || !impact || deleting} onClick={remove}>
            {deleting ? "削除しています…" : "すべて削除する"}
          </Button>
        </>
      }
    >
      <Note tone="warn">キャリアプランと、次のものがすべて消えます。Chartmetric から取り込んだ数字の推移と本人用のURLも消えます。</Note>
      {loadError ? (
        <p className="mt-3 text-sm text-red-600">{loadError}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          {rows.map(([label, n]) => (
            <li key={label} className="flex justify-between gap-3 px-3 py-2">
              <span>{label}</span>
              <span className="tabular-nums text-slate-600">{n === undefined ? "…" : `${n}件`}</span>
            </li>
          ))}
        </ul>
      )}
      {!!impact?.members && <p className="mt-2 text-[12.5px] text-slate-500">本人はログインできなくなります。</p>}
      <label className="mt-4 block text-xs font-semibold text-slate-600">
        確認のため、アーティスト名「{name}」を入力してください
        <input
          className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-sm outline-none focus:border-red-400"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          disabled={deleting}
        />
      </label>
    </Modal>
  );
}
