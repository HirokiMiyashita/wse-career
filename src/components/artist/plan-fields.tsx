"use client";

import { useState } from "react";
import { formatNow, today } from "@/lib/domain/calc";
import { goalKey, proposeStepGoals } from "@/lib/domain/step-goals";
import type { ListenersPath } from "@/lib/domain/growth";
import { stepFirstYear } from "@/lib/domain/plan-period";
import { isListenersKpi, type Kpi, type Pillar, type PillarKey, type Step } from "@/lib/domain/types";
import { GrowthPicker, type AboutArtist, type PeerSet } from "@/components/artist/growth-picker";
import { cn } from "@/lib/utils";

/** 編集中の指標。未入力だったものは、保存するまで入力中の文字を typed に持つ */
export type KpiEdit = Kpi & { typed?: string };
export type PillarEdit = Omit<Pillar, "kpis"> & { kpis: KpiEdit[] };
/** from は、もとのステップの番号（新しく足したものは null）。外しても、企画が別の時期にずれないようにする */
export type StepEdit = Step & { from: number | null };
/** 未入力だった指標は、入れた値を進み具合の起点にもする */
const editNow = (k: KpiEdit, v: string): KpiEdit => (k.unset ? { ...k, typed: v, base: Number(v), now: Number(v) } : { ...k, now: Number(v) });
export const finishKpi = ({ typed, unset, ...k }: KpiEdit): Kpi => (unset && !typed ? { ...k, unset } : k);
export const input = "h-9 w-full rounded-lg border bg-white px-2.5 text-sm outline-none focus:border-primary";
export const small = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";

/** 柱（目標と指標）とステップの編集欄。プランの見直しと、次のプランづくりで使う */
export function PlanFields({ pillars, setPillars, steps, setSteps, path, setPath, chartmetricId, horizonYear, about, lockedNow, targetHint, stepsAction }: {
  pillars: PillarEdit[];
  setPillars: React.Dispatch<React.SetStateAction<PillarEdit[]>>;
  steps: StepEdit[];
  setSteps: React.Dispatch<React.SetStateAction<StepEdit[]>>;
  path: ListenersPath | null;
  setPath: (p: ListenersPath) => void;
  chartmetricId?: number;
  horizonYear: number;
  about: AboutArtist;
  /** 「いま」をここで直せない指標（いまのプランの値を使うもの） */
  lockedNow?: (pillar: PillarKey, k: Kpi) => boolean;
  targetHint?: (k: Kpi) => string | null;
  stepsAction?: React.ReactNode;
}) {
  const [peerSet, setPeerSet] = useState<PeerSet | null>(null);
  const listeners = pillars.flatMap((p) => p.kpis).find(isListenersKpi);
  const updPillar = (i: number, patch: Partial<PillarEdit>) => setPillars(pillars.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const kpiRows = pillars.flatMap((p) => p.kpis.filter((k) => k.label.trim()).map((k) => ({ pillar: p.id, k })));
  const setGoal = (i: number, pillar: PillarKey, label: string, v: string) =>
    setSteps(steps.map((x, j) => (j !== i ? x : { ...x, goals: [...(x.goals ?? []).filter((g) => !(g.pillar === pillar && g.label === label)), ...(v.trim() === "" ? [] : [{ pillar, label, value: Number(v) }])] })));
  /** 空欄の時期ごとの目標に、柱の目標から割り振った案を入れる（入っている値は変えない） */
  const fillGoals = () => {
    const props = proposeStepGoals({ pillars: pillars.map((p) => ({ id: p.id, kpis: p.kpis })), steps, horizonYear, path, today: today() });
    setSteps(
      steps.map((s, i) => {
        const have = new Set((s.goals ?? []).map((g) => goalKey(g.pillar, g.label)));
        const add = kpiRows.flatMap(({ pillar, k }) => {
          const v = props[i]?.[goalKey(pillar, k.label)];
          return v === undefined || have.has(goalKey(pillar, k.label)) ? [] : [{ pillar, label: k.label, value: v }];
        });
        return add.length ? { ...s, goals: [...(s.goals ?? []), ...add] } : s;
      }),
    );
  };
  return (
    <>
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <b>4つの柱</b>
        {listeners && !listeners.unset && chartmetricId !== undefined && (
          <div className="mt-3 rounded-lg border bg-slate-50 p-3">
            <div className="mb-2 text-[13px] font-semibold">月間リスナーの目標を、データから選ぶ</div>
            <GrowthPicker
              chartmetricId={chartmetricId}
              listeners={listeners.now}
              horizonYear={horizonYear}
              set={peerSet}
              onSet={setPeerSet}
              path={path}
              about={about}
              onPick={(next) => {
                setPath(next);
                const target = next.points[next.points.length - 1].value;
                setPillars((ps) => ps.map((p) => ({ ...p, kpis: p.kpis.map((k) => (isListenersKpi(k) ? { ...k, target } : k)) })));
              }}
            />
          </div>
        )}
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          {pillars.map((p, i) => (
            <div key={p.id} className="rounded-lg border p-3">
              <div className="flex gap-2">
                <input className={cn(small, "w-28 font-bold")} value={p.name} onChange={(e) => updPillar(i, { name: e.target.value })} />
                <input className={cn(small, "flex-1")} value={p.goal} onChange={(e) => updPillar(i, { goal: e.target.value })} placeholder="この柱のゴール" />
              </div>
              <div className="mt-2 space-y-1.5">
                {p.kpis.map((k, j) => (
                  <div key={j} className="flex flex-wrap items-center gap-1.5 text-[12px]">
                    <input className={cn(small, "w-40")} value={k.label} onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? { ...x, label: e.target.value } : x)) })} />
                    いま
                    {lockedNow?.(p.id, k) ? <b className="px-1 tabular-nums">{formatNow(k)}</b> : <input type="number" className={cn(small, "w-20 text-right")} value={k.unset ? (k.typed ?? "") : k.now} placeholder="未入力" onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? editNow(x, e.target.value) : x)) })} />}
                    → 目標
                    <input type="number" className={cn(small, "w-20 text-right")} value={k.target} onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? { ...x, target: Number(e.target.value) } : x)) })} />
                    <input className={cn(small, "w-14")} value={k.unit} onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? { ...x, unit: e.target.value } : x)) })} />
                    <button onClick={() => updPillar(i, { kpis: p.kpis.filter((_, m) => m !== j) })} className="text-[11px] text-slate-400 hover:text-red-600">
                      外す
                    </button>
                    {targetHint?.(k) && <span className="w-full text-[11.5px] text-amber-700">{targetHint(k)}</span>}
                  </div>
                ))}
                <button onClick={() => updPillar(i, { kpis: [...p.kpis, { label: "", base: 0, now: 0, target: 0, unit: "" }] })} className="text-[12px] font-semibold text-primary">
                  ＋ 指標を追加
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <b>ステップ</b>
          {stepsAction}
          <button type="button" onClick={fillGoals} className="text-[12px] font-semibold text-primary">
            空欄の「終わりの目標」に案を入れる
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {steps.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5">
              <input className={cn(small, "w-24 font-bold")} value={s.label} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className={cn(small, "min-w-60 flex-1")} value={s.text} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} placeholder="この時期にやること" />
              <span className="flex flex-wrap gap-1">
                {pillars.map((p) => {
                  const on = s.focus.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => setSteps(steps.map((x, j) => (j === i ? { ...x, focus: on ? x.focus.filter((f) => f !== p.id) : [...x.focus, p.id as PillarKey] } : x)))}
                      className={cn("h-7 rounded-full border px-2.5 text-[11.5px]", on ? "border-primary bg-accent font-semibold text-accent-foreground" : "text-slate-500")}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </span>
              {steps.length > 1 && (
                <button onClick={() => setSteps(steps.filter((_, j) => j !== i))} className="text-[11px] text-slate-400 hover:text-red-600">
                  外す
                </button>
              )}
              {i < steps.length - 1 && (
                <input
                  className={cn(small, "w-full")}
                  value={s.vision ?? ""}
                  onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, vision: e.target.value, visionWhy: undefined } : x)))}
                  placeholder="この時期の終わりに目指す姿（任意）"
                />
              )}
              <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
                <span className="font-semibold">{i === steps.length - 1 ? "期限の目標（柱の目標値）" : "終わりの目標"}</span>
                {kpiRows.map(({ pillar, k }) => {
                  const g = s.goals?.find((x) => x.pillar === pillar && x.label === k.label);
                  return (
                    <span key={goalKey(pillar, k.label)} className="inline-flex items-center gap-1">
                      {k.label}
                      {i === steps.length - 1 ? (
                        <b className="tabular-nums text-foreground">{k.target}</b>
                      ) : (
                        <input type="number" className={cn(small, "h-7 w-20 text-right")} value={g?.value ?? ""} placeholder="—" onChange={(e) => setGoal(i, pillar, k.label, e.target.value)} />
                      )}
                      {k.unit}
                    </span>
                  );
                })}
              </div>
              {(stepFirstYear(s.label) ?? 0) > horizonYear && <span className="w-full text-[11.5px] text-amber-700">期限（{horizonYear}年末）より後の時期です。前の時期にまとめるか、外してください</span>}
            </div>
          ))}
          <button onClick={() => setSteps([...steps, { label: "", text: "", focus: [], from: null }])} className="text-[12px] font-semibold text-primary">
            ＋ ステップを追加
          </button>
        </div>
      </section>
    </>
  );
}
