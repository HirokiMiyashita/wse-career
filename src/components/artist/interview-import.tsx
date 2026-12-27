"use client";

import { useRef, useState } from "react";
import { client } from "@/lib/orpc/client";
import type { InterviewInference } from "@/lib/domain/types";
import { useToast } from "@/components/app/overlay";
import { Button } from "@/components/ui/button";

export type InterviewResult = Awaited<ReturnType<typeof client.artists.readInterview>>;

/** AI が推測で埋めた項目の一覧。本人が語ったことと区別して、確かめてもらう */
export function InferredNote({ items, className }: { items?: InterviewInference[]; className?: string }) {
  if (!items?.length) return null;
  return (
    <div className={`rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-amber-900 ${className ?? ""}`}>
      <b>AIが推測で埋めた項目（{items.length}）</b>
      <div>インタビューで本人が直接は語っていないため、ほかの回答から推測しました。本人に確かめてから使ってください。</div>
      <ul className="mt-1 list-disc pl-5">
        {items.map((x) => (
          <li key={x.label}>
            <b>{x.label}</b>：{x.basis}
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
