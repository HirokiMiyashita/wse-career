"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { yen } from "@/lib/domain/calc";
import type { Project } from "@/lib/domain/types";
import { Bar, Tag } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";
import { BreakdownControls, BreakdownRows } from "./breakdown";

const num = "h-8 w-28 rounded-md border bg-white px-2 text-right text-[12.5px] outline-none focus:border-primary";

/**
 * 予算の表。発注済み・支払済みはいつでも入力できる。
 * 予算（金額）は共同承認の前は自由に、承認のあとは変更として記録（承認済み予算を超えるなら判断待ち）
 */
export function BudgetTable({ project: p }: { project: Project }) {
  const { run, pending } = useAction();
  const approved = p.phase >= 3;
  const [adding, setAdding] = useState(false);
  const [openRows, setOpenRows] = useState<Set<number>>(() => new Set());
  const toggle = (i: number) => setOpenRows((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const save = (index: number, patch: Record<string, number | string | null>) =>
    run(
      () => client.projects.updateBudget({ projectId: p.id, index, patch }),
      (r) => (r.pending ? "承認済み予算を超えるため「判断待ち」に上げました（承認で予算に入ります）" : "保存しました"),
    );
  const toNum = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[^\d.-]/g, "")));
  const cats = [...new Set(p.budget.map((b) => b.category))];

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="bg-slate-50 text-left text-xs text-muted-foreground">
            <th className="border-b px-3.5 py-2.5 font-semibold">費目</th>
            <th className="border-b px-3.5 py-2.5 text-right font-semibold">予算</th>
            <th className="border-b px-3.5 py-2.5 text-right font-semibold">発注済み・見込</th>
            <th className="border-b px-3.5 py-2.5 text-right font-semibold">支払済み</th>
            <th className="w-28 border-b px-3.5 py-2.5 font-semibold">消化</th>
          </tr>
        </thead>
        <tbody>
          {cats.map((c) => {
            const rows = p.budget.map((b, i) => ({ b, i })).filter(({ b }) => b.category === c);
            const cp = rows.reduce((s, { b }) => s + (b.plan ?? 0), 0);
            const cc = rows.reduce((s, { b }) => s + (b.committed ?? 0), 0);
            return [
              <tr key={c} className="bg-slate-50 font-bold text-slate-600">
                <td className="px-3.5 py-2">{c}</td>
                <td className="px-3.5 py-2 text-right">{cp ? yen(cp) : "—"}</td>
                <td className="px-3.5 py-2 text-right">{cc ? yen(cc) : "—"}</td>
                <td />
                <td className="px-3.5 py-2">{cp ? <Bar value={(cc / cp) * 100} tone={cc > cp ? "ng" : "primary"} /> : null}</td>
              </tr>,
              ...rows.flatMap(({ b, i }) => [
                <tr key={`${i}-${b.item}`} className="border-b border-slate-100">
                  <td className="py-1.5 pl-7 pr-3.5">
                    {b.item} {b.plan === null && <Tag variant="dashed">条件未確定</Tag>}
                    {!approved && (
                      <button disabled={pending} onClick={() => confirm(`「${b.item}」を予算から外しますか？`) && run(() => client.projects.updateBudget({ projectId: p.id, index: i, patch: {}, remove: true }), "外しました")} className="ml-2 text-[11px] text-slate-400 hover:text-red-600">
                        外す
                      </button>
                    )}
                    <BreakdownControls projectId={p.id} index={i} line={b} open={openRows.has(i)} onToggle={() => toggle(i)} />
                  </td>
                  {(["plan", "committed", "paid"] as const).map((k) => (
                    <td key={k} className="px-3.5 py-1.5 text-right">
                      <input
                        key={`${k}-${b[k]}`}
                        className={cn(num, k === "plan" && approved && "border-amber-200")}
                        defaultValue={b[k] ?? ""}
                        placeholder="—"
                        inputMode="numeric"
                        title={k === "plan" && approved ? "共同承認のあとの予算の変更は「変更」に記録されます" : undefined}
                        onBlur={(e) => {
                          const v = toNum(e.target.value);
                          if (v !== b[k] && !(v === null && b[k] === null)) save(i, { [k]: v });
                        }}
                      />
                    </td>
                  ))}
                  <td />
                </tr>,
                <BreakdownRows key={`${i}-${b.item}-bd`} line={b} open={openRows.has(i)} />,
              ]),
            ];
          })}
        </tbody>
      </table>
      {!approved ? (
        adding ? (
          <form
            className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(() => client.projects.updateBudget({ projectId: p.id, patch: { category: String(f.get("category")), item: String(f.get("item")), plan: toNum(String(f.get("plan"))) } }), "予算に追加しました").then((r) => r && setAdding(false));
            }}
          >
            <input name="category" required placeholder="費目（例：宣伝）" className={cn(num, "w-32 text-left")} />
            <input name="item" required placeholder="項目（例：広告出稿）" className={cn(num, "w-56 text-left")} />
            <input name="plan" placeholder="金額" inputMode="numeric" className={num} />
            <button className="h-8 rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground" disabled={pending}>
              追加
            </button>
            <button type="button" onClick={() => setAdding(false)} className="text-[12px] text-muted-foreground">
              やめる
            </button>
          </form>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full border-t px-3.5 py-2.5 text-left text-[12.5px] font-semibold text-primary">
            ＋ 予算の項目を追加
          </button>
        )
      ) : (
        <div className="border-t px-3.5 py-2.5 text-[11.5px] text-muted-foreground">
          共同承認のあとは、費用が増える場合「変更を記録」から記録してください。承認されると、費目「変更」として予算に入ります。予算の金額を直接変えた場合も変更として記録され、承認済み予算を超えるときは判断待ちになります。
        </div>
      )}
    </div>
  );
}
