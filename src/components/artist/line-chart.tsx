"use client";

import { useState } from "react";
import { fmt, parseDate, ymd } from "@/lib/domain/calc";
import type { MetricPoint } from "@/lib/domain/metrics";

const time = (p: MetricPoint) => parseDate(p.date).getTime();
/** 目盛りの表記。1万以上は「万」にし、隣の目盛りと同じ表記にならない桁まで出す */
export const tickLabel = (n: number, step: number, max: number) => (max < 10000 ? fmt(n) : n === 0 ? "0" : `${(n / 10000).toFixed(step % 10000 === 0 ? 0 : step % 1000 === 0 ? 1 : step % 100 === 0 ? 2 : 3)}万`);

/** きりのよい目盛り（3〜5本）。増減が読めるよう、0 からではなく値の範囲に合わせる */
export function ticksFor(min: number, max: number) {
  const raw = (max - min || Math.max(max * 0.1, 1)) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((x) => x * mag).find((x) => x >= raw) ?? raw);
  const ticks = [];
  for (let t = Math.floor(min / step) * step; ; t += step) {
    ticks.push(t);
    if (t >= max && ticks.length > 1) return ticks;
  }
}

/** 実際の値と推定値で線の濃さを変えるため、続きごとに分ける（つなぎ目の点は両方に入れる） */
function runs(points: MetricPoint[]) {
  const out: { estimated: boolean; points: MetricPoint[] }[] = [];
  for (let i = 1; i < points.length; i++) {
    const estimated = points[i - 1].estimated || points[i].estimated;
    const last = out.at(-1);
    if (last?.estimated === estimated) last.points.push(points[i]);
    else out.push({ estimated, points: [points[i - 1], points[i]] });
  }
  return out;
}

/** 1つの数字の折れ線。なぞるか、フォーカスして左右キーで、その日の値を出す */
export function LineChart({ points, unit, label }: { points: MetricPoint[]; unit: string; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const t0 = time(points[0]);
  const t1 = time(points[points.length - 1]);
  const values = points.map((p) => p.value);
  const ticks = ticksFor(Math.min(...values), Math.max(...values));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (p: MetricPoint) => ((time(p) - t0) / (t1 - t0 || 1)) * 100;
  const y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  const active = at === null ? null : points[Math.min(at, points.length - 1)];
  const mark = active ?? points[points.length - 1];

  function nearest(clientX: number, box: DOMRect) {
    const t = t0 + ((clientX - box.left) / box.width) * (t1 - t0);
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(time(p) - t) < Math.abs(time(points[best]) - t)) best = i;
    });
    setAt(best);
  }

  return (
    <div className="mt-4 pl-11">
      <div
        className="relative h-40 touch-pan-y rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
        role="slider"
        tabIndex={0}
        aria-label={`${label}の推移`}
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={at ?? points.length - 1}
        aria-valuetext={`${ymd(mark.date)} ${fmt(mark.value)}${unit}${mark.estimated ? "（推定）" : ""}`}
        onPointerMove={(e) => nearest(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => nearest(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!move) return;
          e.preventDefault();
          setAt(Math.max(0, Math.min(points.length - 1, (at ?? points.length - 1) + move)));
        }}
      >
        {ticks.map((t) => (
          <div key={t} className="pointer-events-none absolute inset-x-0 border-t border-slate-200" style={{ top: `${y(t)}%` }}>
            <span className="absolute right-full -translate-y-1/2 pr-2 text-[11px] whitespace-nowrap text-slate-500 tabular-nums">{tickLabel(t, ticks[1] - ticks[0], hi)}</span>
          </div>
        ))}
        <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {runs(points).map((r) => (
            <polyline
              key={r.points[0].date}
              points={r.points.map((p) => `${x(p)},${y(p.value)}`).join(" ")}
              fill="none"
              className={r.estimated ? "stroke-primary/35" : "stroke-primary"}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {active && <div className="pointer-events-none absolute inset-y-0 w-px bg-slate-400" style={{ left: `${x(active)}%` }} />}
        <div className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full bg-primary ring-2 ring-white" style={{ left: `${x(mark)}%`, top: `${y(mark.value)}%` }} />
        {active && (
          <div className="pointer-events-none absolute -top-2 z-10 rounded-md border bg-white px-2 py-1 text-[12px] whitespace-nowrap shadow-sm" style={x(active) > 50 ? { right: `calc(${100 - x(active)}% + 10px)` } : { left: `calc(${x(active)}% + 10px)` }}>
            <b className="tabular-nums">
              {fmt(active.value)}
              {unit}
            </b>
            <span className="ml-1.5 text-slate-500">
              {ymd(active.date)}
              {active.estimated && "（推定）"}
            </span>
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-slate-500">
        <span>{ymd(points[0].date)}</span>
        <span>{ymd(points[points.length - 1].date)}</span>
      </div>
    </div>
  );
}
