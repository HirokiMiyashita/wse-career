"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { isListenersKpi, type Artist, type Kpi, type PillarKey } from "@/lib/domain/types";
import { GrowthPicker, type PeerSet } from "@/components/artist/growth-picker";
import { chartmetricValue } from "@/lib/domain/chartmetric";
import type { ListenersPath } from "@/lib/domain/growth";
import { ChartmetricFetch } from "@/components/artist/chartmetric-fetch";
import { Modal } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 編集中の指標。未入力だったものは、保存するまで入力中の文字を typed に持つ */
type KpiEdit = Kpi & { typed?: string };
/** 未入力だった指標は、入れた値を進み具合の起点にもする */
const editNow = (k: KpiEdit, v: string): KpiEdit => (k.unset ? { ...k, typed: v, base: Number(v), now: Number(v) } : { ...k, now: Number(v) });
const finishKpi = ({ typed, unset, ...k }: KpiEdit): Kpi => (unset && !typed ? { ...k, unset } : k);
const input = "h-9 w-full rounded-lg border bg-white px-2.5 text-sm outline-none focus:border-primary";
const small = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";

/** 現在地の更新：柱の指標の「いま」を入れ直す（月間リスナーなどの定期更新。本人の合意は不要） */
export function KpiButton({ artist }: { artist: Artist }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  const rows = artist.plan.pillars.flatMap((p) => p.kpis.map((k) => ({ pillarId: p.id, pillar: p.name, ...k })));
  const current = () => Object.fromEntries(rows.map((r) => [`${r.pillarId}:${r.label}`, r.unset ? null : r.now]));
  const [values, setValues] = useState<Record<string, number | null>>(current);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setValues(current());
          setOpen(true);
        }}
      >
        現在地を更新
      </Button>
      {open && (
        <Modal
          open
          onClose={() => setOpen(false)}
          title="現在地を更新"
          sub="柱の指標の「いま」を入れ直します（月間リスナーなどの定期的な更新）"
          footer={
            <>
              <Button variant="outline" onClick={() => setOpen(false)}>
                キャンセル
              </Button>
              <Button
                disabled={pending}
                onClick={() =>
                  run(() => client.artists.updateKpis({ artistId: artist.id, values: rows.flatMap((r) => { const now = values[`${r.pillarId}:${r.label}`]; return now == null ? [] : [{ pillarId: r.pillarId, label: r.label, now }]; }) }), "現在地を更新しました").then((r) => r && setOpen(false))
                }
              >
                更新する
              </Button>
            </>
          }
        >
          <ChartmetricFetch
            artist={artist}
            onFetch={(latest) =>
              setValues((v) => ({
                ...v,
                ...Object.fromEntries(
                  rows.flatMap((r) => {
                    const x = chartmetricValue(r, { latest });
                    return x ? [[`${r.pillarId}:${r.label}`, x.value]] : [];
                  }),
                ),
              }))
            }
          />
          <div className="space-y-1.5">
            {rows.map((r) => (
              <label key={`${r.pillarId}:${r.label}`} className="flex items-center gap-2 text-[13px]">
                <span className="w-16 shrink-0 text-[11.5px] text-muted-foreground">{r.pillar}</span>
                <span className="min-w-0 flex-1">{r.label}</span>
                <input type="number" className={cn(small, "w-28 text-right")} value={values[`${r.pillarId}:${r.label}`] ?? ""} placeholder="未入力" onChange={(e) => setValues({ ...values, [`${r.pillarId}:${r.label}`]: e.target.value === "" ? null : Number(e.target.value) })} />
                <span className="w-32 shrink-0 text-[11.5px] text-muted-foreground">
                  {r.unit}（目標 {r.target.toLocaleString("ja-JP")}）
                </span>
              </label>
            ))}
          </div>
          <Note className="mt-3">目指す姿・柱の目標・ステップを変えるときは「プランを見直す」から行います（本人の合意が必要です）。</Note>
        </Modal>
      )}
    </>
  );
}

/** プランの見直し：目指す姿・柱（目標と指標）・ステップを編集する。確定済みなら本人＋WSの合意を取り直す */
export function PlanEditor({ artist }: { artist: Artist }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const pl = artist.plan;
  const [vision, setVision] = useState(pl.vision);
  const [pillars, setPillars] = useState(pl.pillars.map((p) => ({ ...p, kpis: p.kpis.map((k): KpiEdit => ({ ...k })) })));
  const [steps, setSteps] = useState(pl.steps.map((s) => ({ ...s, focus: [...s.focus] })));
  const [path, setPath] = useState<ListenersPath | null>(pl.listenersPath ?? null);
  const [peerSet, setPeerSet] = useState<PeerSet | null>(null);
  const listeners = pillars.flatMap((p) => p.kpis).find(isListenersKpi);
  const [reason, setReason] = useState("");
  const confirmed = pl.status === "確定";
  const updPillar = (i: number, patch: Partial<(typeof pillars)[number]>) => setPillars(pillars.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-4">
      {confirmed && <Note tone="warn">このプランは確定しています。保存すると下書きに戻り、「判断待ち」で本人とWSの合意を取り直します（本人用ページにも表示されます）。</Note>}
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <label className="text-xs font-semibold text-slate-600">
          {pl.horizon}に目指す姿
          <textarea rows={2} className={cn(input, "mt-1 h-auto py-2 leading-relaxed")} value={vision} onChange={(e) => setVision(e.target.value)} />
        </label>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <b>4つの柱</b>
        {listeners && pl.chartmetric && (
          <div className="mt-3 rounded-lg border bg-slate-50 p-3">
            <div className="mb-2 text-[13px] font-semibold">月間リスナーの目標を、データから選ぶ</div>
            <GrowthPicker
              chartmetricId={pl.chartmetric.id}
              listeners={listeners.now}
              horizonYear={Number(pl.horizon.slice(0, 4))}
              set={peerSet}
              onSet={setPeerSet}
              path={path}
              about={{ artistName: artist.name, vision, purpose: pl.purpose ?? "", interview: pl.interview?.summary ?? "", want: pl.memo?.want ?? "", worry: pl.memo?.worry ?? "" }}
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
                    <input type="number" className={cn(small, "w-20 text-right")} value={k.unset ? (k.typed ?? "") : k.now} placeholder="未入力" onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? editNow(x, e.target.value) : x)) })} />
                    → 目標
                    <input type="number" className={cn(small, "w-20 text-right")} value={k.target} onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? { ...x, target: Number(e.target.value) } : x)) })} />
                    <input className={cn(small, "w-14")} value={k.unit} onChange={(e) => updPillar(i, { kpis: p.kpis.map((x, m) => (m === j ? { ...x, unit: e.target.value } : x)) })} />
                    <button onClick={() => updPillar(i, { kpis: p.kpis.filter((_, m) => m !== j) })} className="text-[11px] text-slate-400 hover:text-red-600">
                      外す
                    </button>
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
        <b>ステップ</b>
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
            </div>
          ))}
          <button onClick={() => setSteps([...steps, { label: "", text: "", focus: [] }])} className="text-[12px] font-semibold text-primary">
            ＋ ステップを追加
          </button>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <label className="text-xs font-semibold text-slate-600">
          見直した理由（レビューの記録に残ります）
          <input className={cn(input, "mt-1")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：1st EPの結果を受けて、ライブの目標を上げる" />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={() => router.back()}>
            キャンセル
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              run(
                () => client.artists.updatePlan({ artistId: artist.id, vision, pillars: pillars.map((p) => ({ ...p, kpis: p.kpis.map(finishKpi) })), steps, reason, listenersPath: path ?? undefined }),
                (r) => (r.needsAgreement ? "プランを見直しました。本人とWSの合意（判断待ち）を取り直します" : "プランを保存しました"),
              ).then((r) => r && router.push(`/dashboard/artists/${artist.id}`))
            }
          >
            {confirmed ? "見直して合意を取り直す" : "保存する"}
          </Button>
        </div>
      </section>
    </div>
  );
}
