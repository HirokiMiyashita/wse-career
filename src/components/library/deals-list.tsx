"use client";

import Link from "next/link";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { md, today } from "@/lib/domain/calc";
import { DEAL_STAGES } from "@/lib/domain/constants";
import type { Deal } from "@/lib/domain/types";
import { Pill } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";

const input = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";

/** 案件：受付（追加）・編集・段階の更新。本人と協議する案件は「受諾判断」で判断待ちに上がる */
export function DealsList({ artistId, deals }: { artistId: string; deals: Deal[] }) {
  const { run, pending } = useAction();
  const [editing, setEditing] = useState<string | "new" | null>(null);

  function form(d?: Deal) {
    return (
      <form
        className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(
            () =>
              client.library.saveDeal({
                id: d?.id,
                artistId,
                title: String(f.get("title")),
                date: String(f.get("date")),
                fee: String(f.get("fee")),
                next: String(f.get("next")),
                sensitive: f.get("sensitive") === "on",
              }),
            d ? "案件を保存しました" : "案件を受け付けました",
          ).then((r) => r && setEditing(null));
        }}
      >
        <label className="text-[11.5px] font-semibold text-slate-600 sm:col-span-2">
          案件
          <input name="title" required defaultValue={d?.title} placeholder="例：アパレルブランド 店舗イベント出演" className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="text-[11.5px] font-semibold text-slate-600">
          受付日
          <input name="date" type="date" required defaultValue={d?.date ?? today()} className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="text-[11.5px] font-semibold text-slate-600">
          条件・金額
          <input name="fee" defaultValue={d?.fee} placeholder="例：提示 ¥150,000" className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="text-[11.5px] font-semibold text-slate-600 sm:col-span-2">
          次にやること
          <input name="next" defaultValue={d?.next} placeholder="例：11/18 条件回答" className={cn(input, "mt-1 w-full")} />
        </label>
        <label className="flex items-center gap-2 text-[12px] text-slate-600 sm:col-span-2">
          <input type="checkbox" name="sensitive" defaultChecked={d?.sensitive} />
          本人と協議する（表現の制約や競合条項がある）。受諾は本人＋WSの判断待ちで決めます
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <button disabled={pending} className="h-8 rounded-md bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground">
            {d ? "保存する" : "受け付ける"}
          </button>
          <button type="button" onClick={() => setEditing(null)} className="text-[12px] text-muted-foreground">
            やめる
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="rounded-xl border bg-card shadow-xs">
      {deals.length === 0 && editing !== "new" && <div className="px-5 py-8 text-center text-sm text-muted-foreground">受付中の案件はありません</div>}
      {deals.map((d) => (
        <div key={d.id} className="border-b border-slate-100 px-5 py-4 last:border-b-0">
          {editing === d.id ? (
            form(d)
          ) : (
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{d.title}</div>
                <div className="text-[11.5px] text-muted-foreground">
                  {md(d.date)} 受付 ・ {d.fee || "条件未提示"} ・ 次：{d.next || "—"}
                </div>
              </div>
              {d.sensitive && <Pill tone="wait">本人と協議</Pill>}
              <button onClick={() => setEditing(d.id)} className="text-[12px] text-primary">
                編集
              </button>
            </div>
          )}
          <div className="mt-2.5 flex gap-1">
            {DEAL_STAGES.map((s, i) => (
              <button
                key={s}
                disabled={pending || i === d.stage}
                title={i === d.stage ? "いまの段階" : `「${s}」にする`}
                onClick={() =>
                  run(() => client.library.setDealStage({ id: d.id, stage: i }), (r) => (r.approval ? "本人と協議する案件のため「判断待ち」に上げました（承認で実施へ）" : `「${s}」にしました`))
                }
                className="flex-1 text-left"
              >
                <div className={cn("h-1 rounded-full", i < d.stage ? "bg-emerald-600" : i === d.stage ? "bg-primary" : "bg-slate-200 hover:bg-indigo-200")} />
                <div className={cn("mt-1 text-[11px]", i === d.stage ? "font-bold text-accent-foreground" : "text-muted-foreground")}>{s}</div>
              </button>
            ))}
          </div>
          {d.sensitive && d.stage === 3 && (
            <Link href="/dashboard/approvals" className="mt-1.5 inline-block text-[11.5px] text-amber-700">
              本人＋WSの判断待ち → 判断待ちを開く
            </Link>
          )}
        </div>
      ))}
      <div className="px-5 py-3">
        {editing === "new" ? (
          form()
        ) : (
          <button onClick={() => setEditing("new")} className="text-[12.5px] font-semibold text-primary">
            ＋ 案件を受け付ける
          </button>
        )}
      </div>
    </section>
  );
}
