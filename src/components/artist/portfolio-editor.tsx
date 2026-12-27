"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { unconfirmedPublic, type Artist, type InterviewInference, type PortfolioDesign } from "@/lib/domain/types";
import { Modal, useToast } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { InferredNote, InterviewImport, type InterviewResult } from "./interview-import";
import { PortfolioLanding, portfolioContent } from "./portfolio-landing";
import { PublishBar, ShowPanel } from "./portfolio-publish";

const ta = "w-full rounded-lg border bg-white px-3 py-2 text-sm leading-relaxed outline-none focus:border-primary";

interface Draft {
  purpose: string;
  core: string;
  persona: string;
  values: string;
  keywords: string;
  /** キャッチコピー（見た目を決めてあるときだけ使う） */
  tagline: string;
  interview: { summary: string; source: string; inferred?: InterviewInference[] } | null;
}

const lines = (s: string) => s.split(/\n|、|,/).map((x) => x.trim()).filter(Boolean);

/** ポートフォリオ（何のために音楽をやっているか・核・なりたい姿・大切にしていること・キーワード）を、外に見せる1枚もののページとして出す */
export function PortfolioView({ artist, canPublish, origin }: { artist: Artist; canPublish: boolean; origin: string }) {
  const pl = artist.plan;
  const pf = pl.portfolio;
  const toast = useToast();
  const { run, pending } = useAction();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  /** AI が出した見た目の案（まだ保存していない） */
  const [preview, setPreview] = useState<PortfolioDesign | null>(null);
  const [designing, setDesigning] = useState(false);
  const tagline = pf?.design?.tagline ?? "";
  const fromSaved = (): Draft => ({ purpose: pl.purpose ?? "", core: pf?.core ?? "", persona: pf?.persona ?? "", values: (pf?.values ?? []).join("\n"), keywords: (pf?.keywords ?? []).join("、"), tagline, interview: null });
  const fromInterview = (r: InterviewResult): Draft => ({ purpose: r.purpose, core: r.core, persona: r.persona, values: r.values.join("\n"), keywords: r.keywords.join("、"), tagline, interview: { summary: r.summary, source: r.source, inferred: r.inferred } });
  const empty = !pl.purpose && !pf;
  const busy = designing || pending;

  async function design() {
    setDesigning(true);
    try {
      setPreview(await client.artists.designPortfolio({ artistId: artist.id, previous: preview ?? pf?.design }));
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "デザインの案を作れませんでした"}`);
    } finally {
      setDesigning(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12.5px] text-slate-500">本人へのインタビューから、アーティストとしての核をまとめます。計画（目指す姿・柱・ステップ）を考えるときの土台にし、自社のブランディングにも使います。</div>
        <div className="flex flex-wrap gap-2">
          {pf && !preview && (
            <Button variant="outline" disabled={busy} onClick={design}>
              {designing ? "デザインを考えています…" : pf.design ? "AIでデザインし直す" : "AIでデザインする"}
            </Button>
          )}
          <Button variant="outline" onClick={() => setImporting(true)}>
            インタビューを取り込む
          </Button>
          {!empty && <Button onClick={() => setDraft(fromSaved())}>編集する</Button>}
        </div>
      </div>

      {canPublish && pf && <PublishBar artistId={artist.id} publishedAt={pf.publishedAt} origin={origin} unconfirmed={unconfirmedPublic(pl.interview)} />}
      {canPublish && pf && pl.chartmetric && <ShowPanel artistId={artist.id} show={pf.show} counts={{ listeners: pl.chartmetric.latest?.listeners ? 1 : 0, streams: pl.chartmetric.tracks?.filter((t) => t.total > 0).length ?? 0, releases: pl.chartmetric.releases?.length ?? 0, playlists: pl.chartmetric.playlists?.length ?? 0 }} asOf={pl.chartmetric.latest?.at} />}

      {preview && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="min-w-0 flex-1 text-[13px]">
            <b>AIのデザイン案です（まだ保存していません）</b>
            <div className="mt-0.5 text-[12.5px] text-slate-600">{preview.reason}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>
              やめる
            </Button>
            <Button variant="outline" disabled={busy} onClick={design}>
              {designing ? "考えています…" : "別の案を出す"}
            </Button>
            <Button disabled={busy} onClick={() => run(() => client.artists.saveDesign({ artistId: artist.id, design: preview }), "デザインを保存しました").then((r) => r && setPreview(null))}>
              この案にする
            </Button>
          </div>
        </div>
      )}

      {empty ? (
        <section className="rounded-xl border border-dashed bg-card p-8 text-center">
          <b>まだポートフォリオがありません</b>
          <div className="mt-1 text-[13px] text-slate-500">インタビューを取り込むと、AIが下書きを作ります。手で書くこともできます。</div>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={() => setImporting(true)}>インタビューを取り込む</Button>
            <Button variant="outline" onClick={() => setDraft(fromSaved())}>
              手で書く
            </Button>
          </div>
        </section>
      ) : (
        <>
          <PortfolioLanding content={portfolioContent(artist)} design={preview ?? pf?.design} />
          {pf?.design && !preview && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[12px] text-muted-foreground">
              <span>デザインの理由（AI）：{pf.design.reason}</span>
              <button type="button" className="underline underline-offset-2 hover:text-foreground disabled:opacity-50" disabled={busy} onClick={() => run(() => client.artists.saveDesign({ artistId: artist.id, design: null }), "デザインを外しました")}>
                デザインを外す
              </button>
            </div>
          )}
          <details className="group mt-4 rounded-2xl border bg-card px-6 py-4 shadow-xs md:px-10">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="font-semibold">もとになったインタビュー（社内だけ。公開ページには出ません）</span>
              <span className="text-[11.5px] text-muted-foreground">
                {pl.interview ? `${pl.interview.source} ・ ${pl.interview.recordedAt}` : "まだ取り込んでいません"}
                {pf && ` ／ 更新：${pf.updatedAt}`}
                {pl.interview && <span className="ml-2 group-open:hidden">開く</span>}
                {pl.interview && <span className="ml-2 hidden group-open:inline">閉じる</span>}
              </span>
            </summary>
            {pl.interview && <div className="mt-3 max-w-[52rem] whitespace-pre-wrap text-[13.5px] leading-loose text-slate-600">{pl.interview.summary}</div>}
            <InferredNote
              items={pl.interview?.inferred}
              className="mt-3 max-w-[52rem]"
              pending={pending}
              onConfirm={canPublish ? (labels) => run(() => client.artists.confirmInferred({ artistId: artist.id, labels }), "本人に確かめたことを記録しました") : undefined}
            />
          </details>
        </>
      )}

      {importing && (
        <Modal open onClose={() => setImporting(false)} title="インタビューを取り込む" sub="質問と回答を貼り付けるか、ファイルを選んでください。AIが要約し、ポートフォリオの下書きを作ります（保存前に確認できます）">
          <InterviewImport
            artistName={artist.name}
            years={pl.years}
            onRead={(r) => {
              setImporting(false);
              setDraft(fromInterview(r));
            }}
          />
        </Modal>
      )}
      {draft && <PortfolioEditor artist={artist} initial={draft} hasDesign={!!pf?.design} onClose={() => setDraft(null)} />}
    </>
  );
}

function PortfolioEditor({ artist, initial, hasDesign, onClose }: { artist: Artist; initial: Draft; hasDesign: boolean; onClose: () => void }) {
  const { run, pending } = useAction();
  const [d, setD] = useState<Draft>(initial);
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  return (
    <Modal
      open
      onClose={onClose}
      title={d.interview ? "インタビューから作った下書き" : "ポートフォリオを編集"}
      sub={d.interview ? "AIの下書きです。本人の言葉とずれているところを直してから保存してください" : undefined}
      footer={
        <>
          <span />
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              キャンセル
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () => client.artists.savePortfolio({ artistId: artist.id, purpose: d.purpose, portfolio: { core: d.core, persona: d.persona, values: lines(d.values), keywords: lines(d.keywords) }, tagline: hasDesign ? d.tagline : undefined, interview: d.interview }),
                  "ポートフォリオを保存しました",
                ).then((r) => r && onClose())
              }
            >
              保存する
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3">
        {hasDesign && (
          <Label text="キャッチコピー（ページで一番大きく出る一言）">
            <input className={cn(ta, "h-9 py-0 font-semibold")} maxLength={40} value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} />
          </Label>
        )}
        <Label text="何のために音楽をやっているか">
          <textarea className={cn(ta, "font-semibold")} rows={2} value={d.purpose} onChange={(e) => set({ purpose: e.target.value })} />
        </Label>
        <Label text="アーティストとしての核">
          <textarea className={ta} rows={3} value={d.core} onChange={(e) => set({ core: e.target.value })} />
        </Label>
        <Label text="なりたい人間像・アーティスト像">
          <textarea className={ta} rows={3} value={d.persona} onChange={(e) => set({ persona: e.target.value })} />
        </Label>
        <Label text="大切にしていること（1行に1つ）">
          <textarea className={ta} rows={4} value={d.values} onChange={(e) => set({ values: e.target.value })} />
        </Label>
        <Label text="計画の基盤になるキーワード（「、」で区切る）">
          <input className={cn(ta, "h-9 py-0")} value={d.keywords} onChange={(e) => set({ keywords: e.target.value })} />
        </Label>
        <InferredNote items={d.interview?.inferred} />
        {d.interview && (
          <details className="rounded-lg border bg-slate-50 px-3 py-2 text-[12.5px]">
            <summary className="cursor-pointer font-semibold">インタビューの要約（{d.interview.source}）</summary>
            <div className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-600">{d.interview.summary}</div>
          </details>
        )}
        <Note>「何のために音楽をやっているか」は、キャリアプランの画面と本人のページにも出ます。ここでの変更は本人の合意を取り直しません（目指す姿・柱・ステップは「プランを見直す」から）。</Note>
      </div>
    </Modal>
  );
}

function Label({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {text}
      <div className="mt-1 font-normal">{children}</div>
    </label>
  );
}
