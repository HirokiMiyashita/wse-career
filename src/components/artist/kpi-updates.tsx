"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { ymd } from "@/lib/domain/calc";
import type { KpiUpdate } from "@/lib/domain/chartmetric";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

const keyOf = (u: KpiUpdate) => `${u.pillarId}:${u.label}`;

/** 取り込んだ Chartmetric の値や、企画の収支の合計が、柱の「いま」と違うときに出す。確認した項目だけを反映する */
export function KpiUpdates({ artistId, updates }: { artistId: string; updates: KpiUpdate[] }) {
  const { run, pending } = useAction();
  // 減る項目は、Chartmetric に載っていない作品があるだけかもしれないので、最初は外しておく（月間リスナーは減ることも普通にある）
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const isOn = (u: KpiUpdate) => checked[keyOf(u)] ?? (!u.manual && (!u.down || u.label.includes("月間リスナー")));
  if (!updates.length) return null;
  const picked = updates.filter(isOn);
  return (
    <section className="mt-4 mb-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-5 text-[13px]">
      <b className="text-[14px]">{updates.every((u) => u.manual) ? "企画の収支" : updates.some((u) => u.manual) ? "Chartmetric の値と企画の収支" : "Chartmetric の値"}を、柱の「いま」に反映しますか？</b>
      <div className="mt-2 space-y-1.5">
        {updates.map((u) => (
          <label key={keyOf(u)} className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <input type="checkbox" className="size-4" checked={isOn(u)} onChange={(e) => setChecked({ ...checked, [keyOf(u)]: e.target.checked })} />
            <span>
              {u.pillar}：{u.label}
            </span>
            <span className="tabular-nums">
              {u.from} → <b>{u.to}</b>
            </span>
            {u.note ? (
              <span className="basis-full pl-[26px] text-[11.5px] leading-relaxed text-slate-500">{u.note}</span>
            ) : (
              <span className="text-[11.5px] text-slate-500">
                {ymd(u.date)} 時点
                {u.down && !u.label.includes("月間リスナー") && "・いまの値より少ないので、Chartmetric に載っていないものがないか確認してください"}
              </span>
            )}
          </label>
        ))}
      </div>
      <Button
        size="sm"
        className="mt-3"
        disabled={pending || !picked.length}
        onClick={() => run(() => client.artists.updateKpis({ artistId, values: picked.map((u) => ({ pillarId: u.pillarId, label: u.label, now: u.value })) }), "柱の「いま」に反映しました")}
      >
        選んだ{picked.length}件を反映する
      </Button>
    </section>
  );
}
