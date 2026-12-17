"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { today } from "@/lib/domain/calc";
import { fitSteps, MAX_YEARS, yearOf } from "@/lib/domain/plan-period";
import type { Artist } from "@/lib/domain/types";
import { finishKpi, input, PlanFields, small, type PillarEdit, type StepEdit } from "@/components/artist/plan-fields";
import { chartmetricValue } from "@/lib/domain/chartmetric";
import type { ListenersPath } from "@/lib/domain/growth";
import { ChartmetricFetch } from "@/components/artist/chartmetric-fetch";
import { Modal } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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
  const [pillars, setPillars] = useState<PillarEdit[]>(pl.pillars.map((p) => ({ ...p, kpis: p.kpis.map((k) => ({ ...k })) })));
  const [steps, setSteps] = useState<StepEdit[]>(pl.steps.map((s, i) => ({ ...s, focus: [...s.focus], from: i })));
  const [path, setPath] = useState<ListenersPath | null>(pl.listenersPath ?? null);
  const oldYear = yearOf(pl.horizon);
  const [year, setYear] = useState(oldYear);
  const thisYear = Number(today().slice(0, 4));
  const years = [...new Set([oldYear, ...Array.from({ length: MAX_YEARS + 1 }, (_, i) => thisYear + i)])].sort();
  const pickYear = (y: number) => {
    setYear(y);
    setSteps(fitSteps(steps, y, (label): StepEdit => ({ label, text: "", focus: [], from: null })));
  };
  const [reason, setReason] = useState("");
  const confirmed = pl.status === "確定";

  return (
    <div className="space-y-4">
      {confirmed && <Note tone="warn">このプランは確定しています。保存すると下書きに戻り、「判断待ち」で本人とWSの合意を取り直します（本人用ページにも表示されます）。</Note>}
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <label className="mb-4 block text-xs font-semibold text-slate-600">
          プランの期限
          <select className={cn(input, "mt-1 block w-44")} value={year} onChange={(e) => pickYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}年末{y === oldYear ? "（いまの期限）" : ""}
              </option>
            ))}
          </select>
        </label>
        {year !== oldYear && (
          <Note tone="primary" className="mb-4">
            期限を{pl.horizon}から{year}年末に変えます。下のステップを新しい期限に合わせて見直してください{year > oldYear ? "（足りない年を空で足しました）" : ""}。{path && "月間リスナーの月ごとの目標は、最終目標の人数はそのままで、新しい期限に届くように計算し直します。"}
            {year > oldYear ? "各指標の目標も、延ばした期間に見合うか確かめてください。" : "短くなったぶん、各指標の目標が高すぎないか確かめてください。"}
          </Note>
        )}
        <label className="text-xs font-semibold text-slate-600">
          {year}年末に目指す姿
          <textarea rows={2} className={cn(input, "mt-1 h-auto py-2 leading-relaxed")} value={vision} onChange={(e) => setVision(e.target.value)} />
        </label>
      </section>

      <PlanFields
        pillars={pillars}
        setPillars={setPillars}
        steps={steps}
        setSteps={setSteps}
        path={path}
        setPath={setPath}
        chartmetricId={pl.chartmetric?.id}
        horizonYear={year}
        about={{ artistName: artist.name, vision, purpose: pl.purpose ?? "", interview: pl.interview?.summary ?? "", want: pl.memo?.want ?? "", worry: pl.memo?.worry ?? "" }}
      />

      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <label className="text-xs font-semibold text-slate-600">
          {year !== oldYear && confirmed ? "期限を変える理由（必須。レビューの記録に残ります）" : "見直した理由（レビューの記録に残ります）"}
          <input className={cn(input, "mt-1")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：1st EPの結果を受けて、ライブの目標を上げる" />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={() => router.back()}>
            キャンセル
          </Button>
          <Button
            disabled={pending || (confirmed && year !== oldYear && !reason.trim())}
            onClick={() =>
              run(
                () => client.artists.updatePlan({ artistId: artist.id, vision, pillars: pillars.map((p) => ({ ...p, kpis: p.kpis.map(finishKpi) })), steps, reason, listenersPath: path ?? undefined, horizonYear: year }),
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
