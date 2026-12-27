"use client";

import { useRef, useState } from "react";
import { client } from "@/lib/orpc/client";
import type { InterviewInference } from "@/lib/domain/types";
import { useToast } from "@/components/app/overlay";
import { Button } from "@/components/ui/button";

export type InterviewResult = Awaited<ReturnType<typeof client.artists.readInterview>>;

/**
 * AI が推測で埋めた項目の一覧。本人が語ったことと区別して、確かめてもらう。
 * onConfirm を渡すと、項目ごとに「本人に確かめた」を記録できる（確かめた項目は一覧から外れる）。
 */
export function InferredNote({ items, className, onConfirm, pending }: { items?: InterviewInference[]; className?: string; onConfirm?: (labels: string[]) => void; pending?: boolean }) {
  if (!items?.length) return null;
  const open = items.filter((x) => !x.confirmedAt);
  const done = items.length - open.length;
  if (!open.length) return <div className={`text-[12px] text-slate-500 ${className ?? ""}`}>AIが推測で埋めた{done}項目は、本人に確認済みです。</div>;
  const btn = "shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11.5px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50";
  return (
    <div className={`rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-amber-900 ${className ?? ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <b>AIが推測で埋めた項目（{open.length}）</b>
        {onConfirm && open.length > 1 && (
          <button type="button" className={btn} disabled={pending} onClick={() => onConfirm(open.map((x) => x.label))}>
            すべて本人に確かめた
          </button>
        )}
      </div>
      <div>インタビューで本人が直接は語っていないため、ほかの回答から推測しました。本人に確かめてから使ってください。{done > 0 && `（ほかに${done}項目は確認済み）`}</div>
      <ul className="mt-1 space-y-1">
        {open.map((x) => (
          <li key={x.label} className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              ・<b>{x.label}</b>：{x.basis}
            </span>
            {onConfirm && (
              <button type="button" className={btn} disabled={pending} onClick={() => onConfirm([x.label])}>
                本人に確かめた
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const ACCEPT = "application/pdf,text/plain,.pdf,.txt,.md";

/** インタビューの文章を貼り付けるか、ファイル（PDF・テキスト）を選んで、AIに読み取らせる */
export function InterviewImport({ artistName, years, onRead, compact }: { artistName?: string; years?: number; onRead: (r: InterviewResult) => void; compact?: boolean }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);

  async function read() {
    setReading(true);
    try {
      const r = await client.artists.readInterview({ text: text.trim() || undefined, file: file ?? undefined, artistName: artistName || undefined, years });
      onRead(r);
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "読み取れませんでした"}`);
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <textarea
        className="w-full rounded-lg border bg-white px-3 py-2 text-sm leading-relaxed outline-none focus:border-primary"
        rows={compact ? 5 : 7}
        value={text}
        placeholder={"インタビューの質問と回答を貼り付けます\n例：Q. 何のために音楽をやっていますか？\nA. 地元の後輩に、ここからでも行けるって見せたい…"}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
          ファイルを選ぶ（PDF・テキスト）
        </Button>
        {file && (
          <span className="text-[12.5px] text-slate-600">
            {file.name}
            <button
              onClick={() => {
                setFile(null);
                if (fileRef.current) fileRef.current.value = "";
              }}
              className="ml-1.5 text-slate-400 hover:text-red-600"
              aria-label="ファイルを外す"
            >
              ×
            </button>
          </span>
        )}
        <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Button size="sm" className="ml-auto" disabled={reading || (!text.trim() && !file)} onClick={read}>
          {reading ? "AIが読んでいます…（1分ほど）" : "AIで読み取る"}
        </Button>
      </div>
    </div>
  );
}
