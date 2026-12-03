"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import type { Artist } from "@/lib/domain/types";
import { Modal } from "@/components/app/overlay";
import { Note, Tag } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { InterviewImport, type InterviewResult } from "./interview-import";

const ta = "w-full rounded-lg border bg-white px-3 py-2 text-sm leading-relaxed outline-none focus:border-primary";

interface Draft {
  purpose: string;
  core: string;
  persona: string;
  values: string;
  keywords: string;
  interview: { summary: string; source: string } | null;
}

const lines = (s: string) => s.split(/\n|、|,/).map((x) => x.trim()).filter(Boolean);

/** ポートフォリオ（何のために音楽をやっているか・核・なりたい姿・大切にしていること・キーワード）とインタビューの要約 */
export function PortfolioView({ artist }: { artist: Artist }) {
  const pl = artist.plan;
  const pf = pl.portfolio;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  const fromSaved = (): Draft => ({ purpose: pl.purpose ?? "", core: pf?.core ?? "", persona: pf?.persona ?? "", values: (pf?.values ?? []).join("\n"), keywords: (pf?.keywords ?? []).join("、"), interview: null });
  const fromInterview = (r: InterviewResult): Draft => ({ purpose: r.purpose, core: r.core, persona: r.persona, values: r.values.join("\n"), keywords: r.keywords.join("、"), interview: { summary: r.summary, source: r.source } });
  const empty = !pl.purpose && !pf;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12.5px] text-slate-500">本人へのインタビューから、アーティストとしての核をまとめます。計画（目指す姿・柱・ステップ）を考えるときの土台にし、自社のブランディングにも使います。</div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setImporting(true)}>
            インタビューを取り込む
          </Button>
          {!empty && <Button onClick={() => setDraft(fromSaved())}>編集する</Button>}
        </div>
      </div>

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
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-4">
            <section className="rounded-xl border bg-linear-to-b from-white to-indigo-50/40 p-5 shadow-xs">
              <div className="text-[12.5px] font-bold text-accent-foreground">何のために音楽をやっているか</div>
              <div className="mt-1.5 text-[20px] font-bold leading-normal tracking-tight">{pl.purpose || <span className="text-slate-400">未入力</span>}</div>
            </section>
            <section className="rounded-xl border bg-card p-5 shadow-xs">
              <Item label="アーティストとしての核">{pf?.core}</Item>
              <Item label="なりたい人間像・アーティスト像">{pf?.persona}</Item>
              <div className="mt-4">
                <div className="text-xs font-semibold text-muted-foreground">大切にしていること</div>
                {pf?.values.length ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13.5px]">
                    {pf.values.map((v) => (
                      <li key={v}>{v}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-1 text-[13px] text-slate-400">未入力</div>
                )}
              </div>
              <div className="mt-4">
                <div className="text-xs font-semibold text-muted-foreground">計画の基盤になるキーワード</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {pf?.keywords.length ? pf.keywords.map((k) => <Tag key={k} variant="primary">{k}</Tag>) : <span className="text-[13px] text-slate-400">未入力</span>}
                </div>
              </div>
              {pf && <div className="mt-4 text-[11.5px] text-muted-foreground">更新：{pf.updatedAt}</div>}
            </section>
          </div>
          <section className="self-start rounded-xl border bg-card p-5 shadow-xs">
            <b>インタビューの要約</b>
            {pl.interview ? (
              <>
                <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {pl.interview.source} ・ {pl.interview.recordedAt}
                </div>
                <div className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">{pl.interview.summary}</div>
              </>
            ) : (
              <div className="mt-1.5 text-[12.5px] text-slate-500">まだ取り込んでいません。</div>
            )}
          </section>
        </div>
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
      {draft && <PortfolioEditor artist={artist} initial={draft} onClose={() => setDraft(null)} />}
    </>
  );
}

function Item({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className="mt-1 text-[14px] leading-relaxed">{children || <span className="text-[13px] text-slate-400">未入力</span>}</div>
    </div>
  );
}

function PortfolioEditor({ artist, initial, onClose }: { artist: Artist; initial: Draft; onClose: () => void }) {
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
                  () => client.artists.savePortfolio({ artistId: artist.id, purpose: d.purpose, portfolio: { core: d.core, persona: d.persona, values: lines(d.values), keywords: lines(d.keywords) }, interview: d.interview }),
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
