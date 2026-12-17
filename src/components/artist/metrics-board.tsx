"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { fmt, ymd } from "@/lib/domain/calc";
import { addMonths, compare, METRICS, monthly, type Comparison, type MetricKey, type MetricSeries } from "@/lib/domain/metrics";
import { Panel } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { LineChart } from "@/components/artist/line-chart";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const RANGES = [
  { months: 3, label: "3か月" },
  { months: 12, label: "1年" },
  { months: 24, label: "2年" },
] as const;

/** 増減。色だけに頼らず、記号（▲▼）と符号でも分かるようにする */
function Change({ c }: { c: Comparison | null }) {
  if (!c) return <span className="text-slate-400">—</span>;
  const rounded = c.pct === null ? null : Math.round(c.pct * 10) / 10;
  const sign = Math.sign(c.diff);
  return (
    <span className={cn("tabular-nums", sign > 0 ? "text-emerald-700" : sign < 0 ? "text-red-700" : "text-slate-500")}>
      {sign > 0 ? "▲ +" : sign < 0 ? "▼ −" : "± "}
      {rounded === null ? fmt(Math.abs(c.diff)) : `${Math.abs(rounded).toFixed(1)}%`}
      {c.from.estimated && <span className="ml-1 text-[11px] text-slate-500">（推定）</span>}
    </span>
  );
}

export function SyncButton({ artistId }: { artistId: string }) {
  const { run, pending } = useAction();
  return (
    <Button variant="outline" disabled={pending} onClick={() => run(() => client.artists.syncMetrics({ artistId }), (r) => (r.missed.length ? `数字を取り込みました（${r.missed.join("・")}は取れなかったため、前のままです）` : "数字を取り込みました"))}>
      {pending ? "取り込み中…" : "いま取り込む"}
    </Button>
  );
}

/** 上の大きなグラフ（TrendBoard）で見せる数字。ここでは表だけに出す */
const IN_TRENDS: MetricKey[] = ["spotify_listeners", "youtube_monthly_views"];

export function MetricsBoard({ series }: { series: MetricSeries[] }) {
  const [months, setMonths] = useState<number>(12);
  const shown = METRICS.flatMap((m) => {
    const points = series.find((s) => s.key === m.key)?.points ?? [];
    return points.length ? [{ ...m, points }] : [];
  });
  const missing = METRICS.filter((m) => !shown.some((s) => s.key === m.key));
  const [picked, setPicked] = useState<MetricKey>(METRICS[0].key);
  const table = shown.find((s) => s.key === picked) ?? shown[0];
  if (!table) return null;
  const cards = shown.filter((s) => !IN_TRENDS.includes(s.key));
  const newest = shown.map((s) => s.points[s.points.length - 1].date).sort()[shown.length - 1];
  const since = addMonths(newest, -months);

  return (
    <>
      <h2 className="mt-6 mb-2 text-[15px] font-bold">フォロワー</h2>
      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="フォロワーのグラフの期間">
        {RANGES.map((r) => (
          <button
            key={r.months}
            type="button"
            aria-pressed={months === r.months}
            onClick={() => setMonths(r.months)}
            className={cn("rounded-lg border px-3 py-1.5 text-[12.5px]", months === r.months ? "border-primary bg-accent font-semibold text-accent-foreground" : "bg-white text-slate-600 hover:border-slate-400")}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map((s) => {
          const last = s.points[s.points.length - 1];
          const points = s.points.filter((p) => p.date >= since);
          return (
            <section key={s.key} className="min-w-0 rounded-xl border bg-card p-5 shadow-xs">
              <h2 className="text-[13px] font-bold">{s.label}</h2>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-[26px] font-bold tracking-tight">
                  {fmt(last.value)}
                  <span className="ml-0.5 text-[13px] font-medium text-slate-500">{s.unit}</span>
                </span>
                <span className="text-[12.5px] text-slate-500">
                  前月比 <Change c={compare(s.points, 1)} />
                </span>
                <span className="text-[12.5px] text-slate-500">
                  前年比 <Change c={compare(s.points, 12)} />
                </span>
              </div>
              <div className="text-[11.5px] text-slate-500">{ymd(last.date)} 時点</div>
              {points.length > 1 ? <LineChart points={points} unit={s.unit} label={s.label} /> : <p className="py-16 text-center text-[12.5px] text-slate-500">この期間の値が足りません</p>}
            </section>
          );
        })}
      </div>

      {cards.some((s) => s.points.some((p) => p.estimated && p.date >= since)) && <p className="mt-3 text-[12px] text-slate-500">薄い線は、値を取れなかった日を Chartmetric が前後の値から推定したものです。「（推定）」の増減は、その推定値と比べています。</p>}
      {missing.length > 0 && <p className="mt-1 text-[12px] text-slate-500">Chartmetric にデータがないもの：{missing.map((m) => m.label).join("、")}</p>}

      <Panel title="月ごとの数字" className="mt-4" bodyClassName="p-5">
        <label className="mb-3 flex items-center gap-2 text-[12.5px] text-slate-600">
          表示する数字
          <select className="h-8 rounded-md border bg-white px-2 outline-none focus:border-primary" value={table.key} onChange={(e) => setPicked(e.target.value as MetricKey)}>
            {shown.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-left text-[12px] text-slate-500">
              <tr className="border-b">
                <th className="py-2 font-medium">月</th>
                <th className="py-2 text-right font-medium">月の最後の値</th>
                <th className="py-2 text-right font-medium">前月比</th>
                <th className="py-2 text-right font-medium">前年比</th>
              </tr>
            </thead>
            <tbody>
              {monthly(table.points).map((r) => (
                <tr key={r.month} className="border-b last:border-0">
                  <td className="py-2">
                    {Number(r.month.slice(0, 4))}年{Number(r.month.slice(5))}月<span className="ml-1.5 text-[11.5px] text-slate-400">{Number(r.point.date.slice(8))}日時点{r.point.estimated && "・推定"}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {fmt(r.point.value)}
                    {table.unit}
                  </td>
                  <td className="py-2 text-right">
                    <Change c={r.mom} />
                  </td>
                  <td className="py-2 text-right">
                    <Change c={r.yoy} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
