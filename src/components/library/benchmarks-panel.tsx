"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import type { Benchmarks } from "@/lib/domain/constants";
import { Panel } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";

const input = "h-8 w-16 rounded-md border bg-white px-2 text-right text-[12.5px] outline-none focus:border-primary";

/** 社内の目安：計画チェック・AIの案・プランづくりで使う。振り返りの結果を見て管理者が更新する */
export function BenchmarksPanel({ bm, canEdit }: { bm: Benchmarks; canEdit: boolean }) {
  const { run, pending } = useAction();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(bm);
  const num = (k: keyof Benchmarks) => <input type="number" step="0.1" className={input} value={v[k] as number} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />;
  const rows: [string, React.ReactNode, React.ReactNode, string][] = [
    ["告知開始 → 本番", `${bm.announceWeeksMin}〜${bm.announceWeeksMax}週`, <>{num("announceWeeksMin")}〜{num("announceWeeksMax")}週</>, "計画チェック・AIの案の告知期間"],
    ["ライブ転換率（動員÷月間リスナー）", `${bm.convMin}〜${bm.convMax}%`, <>{num("convMin")}〜{num("convMax")}%</>, "満員に必要な転換率の判定・動員目標の提案"],
    ["物販購買率", `${bm.merchRateMin}〜${bm.merchRateMax}%`, <>{num("merchRateMin")}〜{num("merchRateMax")}%</>, "収支の前提の目安"],
  ];
  return (
    <Panel
      title="社内の目安"
      className="self-start"
      action={
        canEdit && !edit ? (
          <button onClick={() => setEdit(true)} className="text-xs text-primary">
            編集
          </button>
        ) : undefined
      }
    >
      <table className="w-full text-[13px]">
        <tbody>
          {rows.map(([label, view, editor, use]) => (
            <tr key={label} className="border-b border-slate-100 last:border-b-0">
              <td className="px-5 py-2.5 text-xs">
                {label}
                <div className="text-[11px] text-muted-foreground">使われる所：{use}</div>
              </td>
              <td className={cn("whitespace-nowrap px-5 py-2.5 text-right", !edit && "font-bold")}>{edit ? editor : view}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-5 pb-4 pt-2 text-xs text-muted-foreground">
        {edit ? (
          <>
            <input className="h-8 w-full rounded-md border bg-white px-2 text-[12.5px]" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="根拠（どの振り返りから決めたか）" />
            <div className="mt-2 flex gap-2">
              <button disabled={pending} onClick={() => run(() => client.library.saveBenchmarks(v), "社内の目安を保存しました").then((r) => r && setEdit(false))} className="h-8 rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground">
                保存する
              </button>
              <button onClick={() => (setV(bm), setEdit(false))} className="text-[12px]">
                やめる
              </button>
            </div>
          </>
        ) : (
          <>根拠：{bm.note || "—"}。振り返りの結果を見て、管理者が更新します。</>
        )}
      </div>
    </Panel>
  );
}
