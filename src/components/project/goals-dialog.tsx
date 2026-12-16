"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { fmt } from "@/lib/domain/calc";
import type { TrackStat } from "@/lib/domain/chartmetric";
import type { Goal, PillarKey, PlanModel, Project } from "@/lib/domain/types";
import { Modal } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

const input = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";

/** 企画の目標と、収支の前提（想定リスナー・転換率・キャパ・チケット・物販）を編集する */
export function GoalsButton({ project, pillars, topTrack }: { project: Project; pillars: { id: PillarKey; name: string }[]; topTrack?: TrackStat }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        目標と前提を編集
      </Button>
      {open && <GoalsDialog project={project} pillars={pillars} topTrack={topTrack} onClose={() => setOpen(false)} />}
    </>
  );
}

function GoalsDialog({ project: p, pillars, topTrack, onClose }: { project: Project; pillars: { id: PillarKey; name: string }[]; topTrack?: TrackStat; onClose: () => void }) {
  const { run, pending } = useAction();
  const [goals, setGoals] = useState<Goal[]>(p.goals);
  const [model, setModel] = useState<PlanModel>(p.model);
  const approved = p.phase >= 3;
  const upd = (i: number, patch: Partial<Goal>) => setGoals((gs) => gs.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  const m = (k: keyof PlanModel, label: string, unit: string, hint?: string) => (
    <label className="text-[12px] font-semibold text-slate-600">
      {label}
      <span className="mt-1 flex items-center gap-1.5 font-normal">
        <input type="number" className={`${input} w-28 text-right`} value={model[k] ?? ""} onChange={(e) => setModel({ ...model, [k]: e.target.value === "" ? undefined : Number(e.target.value) })} />
        <span className="text-[11.5px] text-muted-foreground">{unit}</span>
      </span>
      {hint && <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">{hint}</span>}
    </label>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="目標と収支の前提"
      sub={p.title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              run(() => client.projects.updateGoals({ projectId: p.id, goals, model }), (r) => (r.pending ? "共同承認した目標の変更のため「判断待ち」に上げました（承認で反映）" : "保存しました")).then((r) => r && onClose())
            }
          >
            {approved ? "判断待ちに上げる" : "保存する"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {approved && <Note tone="warn">共同承認のあとの目標・前提の変更は、本人＋WSの判断待ちになり、承認がそろった時点で反映されます。</Note>}
        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">この企画の目標</div>
          <div className="space-y-1.5">
            {goals.map((g, i) => (
              <div key={g.id} className="flex flex-wrap items-center gap-1.5">
                <input className={`${input} w-44`} value={g.label} onChange={(e) => upd(i, { label: e.target.value })} />
                <input type="number" className={`${input} w-28 text-right`} value={g.target} onChange={(e) => upd(i, { target: Number(e.target.value) })} />
                <input className={`${input} w-16`} value={g.unit} onChange={(e) => upd(i, { unit: e.target.value })} placeholder="単位" />
                <input className={`${input} w-24`} value={g.due} onChange={(e) => upd(i, { due: e.target.value })} placeholder="期限" />
                <select className={`${input} w-24`} value={g.pillar ?? ""} onChange={(e) => upd(i, { pillar: (e.target.value || null) as PillarKey | null })}>
                  <option value="">柱なし</option>
                  {pillars.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <button onClick={() => setGoals(goals.filter((_, j) => j !== i))} className="text-[11.5px] text-slate-400 hover:text-red-600">
                  外す
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={() => setGoals([...goals, { id: `G${goals.reduce((n, g) => Math.max(n, Number(g.id.replace(/\D/g, "")) || 0), 0) + 1}`, label: "", now: 0, target: 0, unit: "", due: "未定", basis: "企画で追加", pillar: null }])}
            className="mt-1.5 text-[12px] font-semibold text-primary"
          >
            ＋ 目標を追加
          </button>
          <div className="mt-1 text-[11px] text-muted-foreground">単位を「円以上」にすると収支の目標になります。柱の指標と同じ名前にすると、振り返りの結果が柱の数値に反映されます。</div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">収支の前提（「続けられるか」の計算に使う）</div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {m("listeners", "想定の月間リスナー", "人", "企画の時点で見込むリスナー")}
            {m("conv", "想定のライブ転換率", "%", "リスナーのうちライブに来る割合")}
            {m("record", "本人のこれまでの転換率", "%", "過去のライブの実績")}
            {m("capacity", "会場のキャパ", "人")}
            {m("price", "チケット単価", "円")}
            {m("merchRate", "物販の購買率", "%", "来場者のうち物販を買う割合")}
            {m("merchSpend", "物販の平均購入額", "円")}
            {m("plays", "作品の再生数", "回", topTrack?.last30 ? `参考：いちばん聴かれている「${topTrack.title}」が直近30日で${fmt(topTrack.last30)}回` : "この企画の作品で見込む再生数")}
            {m("perPlay", "1再生あたりの収入", "円")}
          </div>
        </div>
      </div>
    </Modal>
  );
}
