"use client";

import { useRef, useState } from "react";
import { client } from "@/lib/orpc/client";
import { yen } from "@/lib/domain/calc";
import type { BreakdownItem, BudgetBreakdown, BudgetLine } from "@/lib/domain/types";
import { Modal, useToast } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const field = "h-8 w-full rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";
const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,text/plain,.pdf,.txt,.md,.csv";

type Draft = Omit<BudgetBreakdown, "recordedAt">;
const sumOf = (items: BreakdownItem[]) => items.reduce((s, x) => s + (x.amount || 0), 0);

/** 予算の行の下に出す内訳（開閉式）。振り返りのため、明細を読み込んだら費目の下に展開して見られる */
export function BreakdownRows({ line, open }: { line: BudgetLine; open: boolean }) {
  const bd = line.breakdown;
  if (!open || !bd) return null;
  const sum = sumOf(bd.items);
  const base = line.paid ?? line.committed;
  return (
    <>
      {bd.items.map((x, j) => (
        <tr key={j} className="bg-slate-50/60 text-[12.5px] text-slate-600">
          <td className="py-1 pl-12 pr-3.5">
            {x.label}
            {x.vendor && <span className="ml-1.5 text-[11.5px] text-slate-400">／{x.vendor}</span>}
            {x.note && <span className="ml-1.5 text-[11.5px] text-slate-400">（{x.note}）</span>}
          </td>
          <td />
          <td />
          <td className="px-3.5 py-1 text-right">{yen(x.amount)}</td>
          <td />
        </tr>
      ))}
      <tr className="border-b border-slate-100 bg-slate-50/60 text-[11.5px] text-slate-500">
        <td className="py-1.5 pl-12 pr-3.5" colSpan={3}>
          {[bd.issuer && `発行元：${bd.issuer}`, bd.source && `読み込んだ書類：${bd.source}`, `記録：${bd.recordedAt}`].filter(Boolean).join(" ・ ")}
          {bd.total !== null && bd.total !== sum && <span className="ml-2 text-amber-700">書類の合計 {yen(bd.total)} と内訳の合計が一致しません（税・値引きの扱いを確認）</span>}
          {base !== null && base !== 0 && bd.total === null && base !== sum && <span className="ml-2 text-amber-700">{line.paid !== null ? "支払済み" : "発注済み"}の {yen(base)} と内訳の合計が違います</span>}
        </td>
        <td className="px-3.5 py-1.5 text-right font-semibold">計 {yen(sum)}</td>
        <td />
      </tr>
    </>
  );
}

/** 内訳の操作（開閉・明細の読み込み・手入力・編集） */
export function BreakdownControls({ projectId, index, line, open, onToggle }: { projectId: string; index: number; line: BudgetLine; open: boolean; onToggle: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const bd = line.breakdown;

  async function read(file: File) {
    setReading(true);
    try {
      const r = await client.projects.readBreakdown({ projectId, index, file });
      setDraft({ items: r.items.map(({ label, vendor, amount, note }) => ({ label, vendor, amount, note })), issuer: r.issuer, total: r.total, source: r.source });
      if (!r.items.length) toast("内訳の行を読み取れませんでした。手で入力してください");
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "読み取れませんでした"}`);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <span className="ml-2 inline-flex items-center gap-2 text-[11px]">
      {bd ? (
        <button onClick={onToggle} className="font-semibold text-primary">
          {open ? "▾" : "▸"} 内訳 {bd.items.length}件
        </button>
      ) : null}
      <button disabled={reading} onClick={() => fileRef.current?.click()} className="text-slate-400 hover:text-primary" title="納品後の明細書・請求書（PDF・画像）から内訳を作ります">
        {reading ? "読み取り中…" : bd ? "明細を読み込み直す" : "明細を読み込む"}
      </button>
      <button onClick={() => setDraft(bd ? { items: bd.items.map((x) => ({ ...x })), issuer: bd.issuer, total: bd.total, source: bd.source } : { items: [{ label: "", vendor: "", amount: 0, note: "" }], issuer: "", total: null, source: "" })} className="text-slate-400 hover:text-primary">
        {bd ? "内訳を直す" : "手で入力"}
      </button>
      <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      {draft && <BreakdownEditor projectId={projectId} index={index} line={line} initial={draft} onClose={() => setDraft(null)} />}
    </span>
  );
}

function BreakdownEditor({ projectId, index, line, initial, onClose }: { projectId: string; index: number; line: BudgetLine; initial: Draft; onClose: () => void }) {
  const { run, pending } = useAction();
  const [d, setD] = useState<Draft>(initial);
  const upd = (j: number, patch: Partial<BreakdownItem>) => setD({ ...d, items: d.items.map((x, k) => (k === j ? { ...x, ...patch } : x)) });
  const sum = sumOf(d.items);
  const items = d.items.filter((x) => x.label.trim());
  const save = (breakdown: Draft | null) =>
    run(() => client.projects.saveBreakdown({ projectId, index, breakdown }), breakdown ? "内訳を保存しました" : "内訳を消しました").then((r) => r && onClose());

  return (
    <Modal
      open
      onClose={onClose}
      title={`内訳：${line.category}・${line.item}`}
      sub={d.source ? `「${d.source}」からAIが読み取った案です。書類と見比べて直してから保存してください` : "依頼先・内容・金額を記録します。振り返りと、次に予算を組むときの参考になります"}
      footer={
        <>
          <div>
            {line.breakdown && (
              <Button variant="ghost" className="text-red-600" disabled={pending} onClick={() => confirm("この行の内訳を消しますか？") && save(null)}>
                内訳を消す
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              キャンセル
            </Button>
            <Button disabled={pending || !items.length} onClick={() => save({ ...d, items: items.map((x) => ({ ...x, label: x.label.trim(), vendor: x.vendor.trim(), note: x.note.trim() })) })}>
              保存する
            </Button>
          </div>
        </>
      }
    >
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <label className="text-[11.5px] font-semibold text-slate-500">
          発行元（制作会社など）
          <input className={cn(field, "mt-1")} value={d.issuer} onChange={(e) => setD({ ...d, issuer: e.target.value })} />
        </label>
        <label className="text-[11.5px] font-semibold text-slate-500">
          書類の合計（円）
          <input className={cn(field, "mt-1 text-right")} inputMode="numeric" value={d.total ?? ""} placeholder="—" onChange={(e) => setD({ ...d, total: e.target.value.trim() === "" ? null : Number(e.target.value.replace(/[^\d.-]/g, "")) || 0 })} />
        </label>
      </div>
      <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_minmax(0,1fr)_1.5rem] gap-1.5 text-[11px] font-semibold text-slate-500">
        <span>内容</span>
        <span>依頼先・担当者</span>
        <span className="text-right">金額（円）</span>
        <span>補足</span>
        <span />
      </div>
      <div className="mt-1 space-y-1.5">
        {d.items.map((x, j) => (
          <div key={j} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_minmax(0,1fr)_1.5rem] items-center gap-1.5">
            <input className={field} value={x.label} placeholder="例：ディレクター費" onChange={(e) => upd(j, { label: e.target.value })} />
            <input className={field} value={x.vendor} placeholder="例：〇〇映像" onChange={(e) => upd(j, { vendor: e.target.value })} />
            <input className={cn(field, "text-right")} inputMode="numeric" value={x.amount || ""} placeholder="0" onChange={(e) => upd(j, { amount: Number(e.target.value.replace(/[^\d.-]/g, "")) || 0 })} />
            <input className={field} value={x.note} placeholder="例：2日間" onChange={(e) => upd(j, { note: e.target.value })} />
            <button onClick={() => setD({ ...d, items: d.items.filter((_, k) => k !== j) })} className="text-slate-400 hover:text-red-600" aria-label="この行を外す">
              ×
            </button>
          </div>
        ))}
      </div>
      <button onClick={() => setD({ ...d, items: [...d.items, { label: "", vendor: "", amount: 0, note: "" }] })} className="mt-2 text-[12px] font-semibold text-primary">
        ＋ 行を追加
      </button>
      <div className="mt-3 flex flex-wrap justify-end gap-x-4 text-[12.5px]">
        <span>
          内訳の合計 <b>{yen(sum)}</b>
        </span>
        {d.total !== null && <span className={d.total === sum ? "text-emerald-700" : "text-amber-700"}>書類の合計 {yen(d.total)}</span>}
        {line.plan !== null && <span className="text-slate-500">予算 {yen(line.plan)}</span>}
      </div>
      {d.total !== null && d.total !== sum && <Note tone="warn" className="mt-2">内訳の合計が書類の合計と合いません。消費税・値引きの行や、読み落としがないか確認してください。</Note>}
      <Note className="mt-2">内訳は記録だけで、予算・発注済み・支払済みの金額は変わりません。</Note>
    </Modal>
  );
}
