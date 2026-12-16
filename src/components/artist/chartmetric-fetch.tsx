"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { client } from "@/lib/orpc/client";
import type { LatestNumbers } from "@/lib/domain/chartmetric";
import type { Artist } from "@/lib/domain/types";
import { useToast } from "@/components/app/overlay";
import { Button } from "@/components/ui/button";

type Candidate = Awaited<ReturnType<typeof client.artists.searchChartmetric>>[number];
const people = (n: number | null) => (n === null ? "不明" : `${n.toLocaleString("ja-JP")}人`);

/** 検索は1回ごとに費用がかかるため、同じ名前の結果はページを開いている間使い回す */
const searched = new Map<string, Promise<Candidate[]>>();
function searchOnce(q: string) {
  const key = q.trim();
  const found = searched.get(key) ?? client.artists.searchChartmetric({ q: key });
  searched.set(key, found);
  found.catch(() => searched.delete(key));
  return found;
}

/** 名前で探して、候補から1人を選ぶ。同名の別人がいるため、必ず人が選ぶ。auto なら、開いたときに name で探しておく */
export function ChartmetricSearch({ name, auto, disabled, onPick }: { name: string; auto?: boolean; disabled?: boolean; onPick: (c: Candidate) => void }) {
  const toast = useToast();
  const [q, setQ] = useState(name);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const busy = searching || disabled;

  async function search() {
    setSearching(true);
    try {
      setCandidates(await searchOnce(q));
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "検索できませんでした"}`);
    } finally {
      setSearching(false);
    }
  }

  const searchOnOpen = useRef(auto && name.trim() ? search : null);
  useEffect(() => {
    const start = searchOnOpen.current;
    searchOnOpen.current = null;
    void start?.();
  }, []);

  return (
    <>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) void search();
        }}
      >
        <input aria-label="Chartmetric で探す名前" className="h-8 min-w-0 flex-1 rounded-md border bg-white px-2 outline-none focus:border-primary" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !q.trim()}>
          {searching ? "検索中…" : "Chartmetric で探す"}
        </Button>
      </form>
      {candidates && (
        <div className="mt-2 space-y-1">
          <p className="text-muted-foreground">{candidates.length ? "同じ名前の別人に注意して選んでください。" : "見つかりませんでした。別の表記で探してください。"}</p>
          {candidates.map((c) => (
            <button key={c.id} type="button" disabled={busy} onClick={() => onPick(c)} className="flex w-full items-center gap-2 rounded-md border bg-white px-2 py-1.5 text-left hover:border-primary">
              {/* 外部の画像をそのまま小さく出すだけなので next/image は使わない */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="size-8 rounded-full object-cover" /> : <span className="size-8 rounded-full bg-slate-200" />}
              <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
              <span className="text-muted-foreground">月間リスナー {people(c.listeners)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Chartmetric のどのアーティストかを選ぶ。
 * onFetch を渡すと、月間リスナーの最新値を取るボタンも出す（保存は「更新する」を押したとき）
 */
export function ChartmetricFetch({ artist, onFetch }: { artist: Artist; onFetch?: (latest: LatestNumbers) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [linked, setLinked] = useState(artist.plan.chartmetric ?? null);
  const [fetched, setFetched] = useState<LatestNumbers | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "取得できませんでした"}`);
    } finally {
      setBusy(false);
    }
  }
  const link = (next: { id: number; name: string } | null) =>
    run(async () => {
      await client.artists.linkChartmetric({ artistId: artist.id, chartmetric: next });
      setLinked(next);
      setFetched(null);
      router.refresh();
    });
  const fetchLatest = () =>
    run(async () => {
      const r = await client.artists.fetchLatest({ artistId: artist.id });
      setFetched(r);
      onFetch?.(r);
    });

  return (
    <div className="mb-3 rounded-lg border bg-slate-50 p-3 text-[12.5px]">
      {linked ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            Chartmetric：
            <a href={`https://app.chartmetric.com/artist/${linked.id}`} target="_blank" rel="noreferrer" className="font-medium underline">
              {linked.name}
            </a>
            <button type="button" disabled={busy} onClick={() => confirm("Chartmetric のアーティストを選び直しますか？ 取り込み済みの数字の推移と、月ごとの目標は消えます（選んだあとに取り込み直せます）") && link(null)} className="ml-2 text-muted-foreground hover:underline">
              選び直す
            </button>
          </span>
          {onFetch && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={fetchLatest}>
              {busy ? "取得中…" : "最新の値を取得"}
            </Button>
          )}
        </div>
      ) : (
        <ChartmetricSearch name={artist.name} disabled={busy} onPick={(c) => link({ id: c.id, name: c.name })} />
      )}
      {fetched && (
        <p className="mt-2 text-muted-foreground">
          {fetched.listeners ? (
            <>
              月間リスナー（Spotify・{fetched.listeners.date} 時点）<b className="text-foreground">{people(fetched.listeners.value)}</b>
            </>
          ) : (
            "月間リスナーは最近30日の値がありません"
          )}
          、EP・アルバム <b className="text-foreground">{fetched.works === null ? "不明" : `${fetched.works}作`}</b>、直近1年のリリース <b className="text-foreground">{fetched.releases}曲</b>。対応する指標の欄に入れました。違うところは直して「更新する」を押すと保存します。
        </p>
      )}
    </div>
  );
}
