"use client";

import { useState } from "react";
import { fmt } from "@/lib/domain/calc";
import { bucketLabel } from "@/lib/domain/trends";
import { tickLabel, ticksFor } from "@/components/artist/line-chart";
import { cn } from "@/lib/utils";

export interface Slot {
  key: string;
  value: number | null;
  target?: number | null;
  estimated?: boolean;
  partial?: boolean;
}

/** 値が続いているところごとに、線を分ける */
function lines(slots: Slot[], of: (s: Slot) => number | null | undefined) {
  const out: { i: number; v: number }[][] = [[]];
  slots.forEach((s, i) => {
    const v = of(s);
    if (v !== null && v !== undefined) out[out.length - 1].push({ i, v });
    else if (out[out.length - 1].length) out.push([]);
  });
  return out.filter((l) => l.length);
}

/** 日・月・年ごとの値のグラフ。人数は折れ線、再生数は棒。なぞるか、フォーカスして左右キーで値を出す */
export function TrendChart({ slots, kind, unit, label }: { slots: Slot[]; kind: "line" | "bar"; unit: string; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const values = slots.flatMap((s) => [s.value, s.target]).filter((v): v is number => v !== null && v !== undefined);
  const ticks = ticksFor(kind === "bar" ? 0 : Math.min(...values), Math.max(...values, 1));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => ((i + 0.5) / slots.length) * 100;
  const y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  const lastFilled = slots.findLastIndex((s) => s.value !== null);
  const index = Math.min(at ?? lastFilled, slots.length - 1);
  const active = at === null ? null : slots[index];
  const note = (s: Slot) => [s.partial && kind === "bar" && "途中まで", s.estimated && "推定を含む"].filter(Boolean).join("・");
  const text = (s: Slot) => `${bucketLabel(s.key)} ${s.value === null ? "データなし" : `${fmt(s.value)}${unit}`}${note(s) ? `（${note(s)}）` : ""}${s.target ? ` 目標 ${fmt(s.target)}${unit}` : ""}`;
  const pick = (clientX: number, box: DOMRect) => setAt(Math.max(0, Math.min(slots.length - 1, Math.floor(((clientX - box.left) / box.width) * slots.length))));
  // 横軸の文字は、重ならないように最大5つ
  const step = Math.max(1, Math.ceil(slots.length / 5));

  return (
    <div className="mt-4 pl-11">
      <div
        className="relative h-52 touch-pan-y rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
        role="slider"
        tabIndex={0}
        aria-label={`${label}の推移`}
        aria-valuemin={0}
        aria-valuemax={slots.length - 1}
        aria-valuenow={index}
        aria-valuetext={text(slots[index])}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!move) return;
          e.preventDefault();
          setAt(Math.max(0, Math.min(slots.length - 1, index + move)));
        }}
      >
        {ticks.map((t) => (
          <div key={t} className="pointer-events-none absolute inset-x-0 border-t border-slate-200" style={{ top: `${y(t)}%` }}>
            <span className="absolute right-full -translate-y-1/2 pr-2 text-[11px] whitespace-nowrap text-slate-500 tabular-nums">{tickLabel(t, ticks[1] - ticks[0], hi)}</span>
          </div>
        ))}
        {kind === "bar" ? (
          <div className="pointer-events-none absolute inset-0 flex" aria-hidden>
            {slots.map((s, i) => (
              <div key={s.key} className={cn("flex min-w-0 flex-1 items-end justify-center", slots.length <= 100 && "px-px")}>
                {s.value !== null && <div className={cn("w-full max-w-10 rounded-t-[3px]", s.partial || s.estimated ? "bg-primary/40" : "bg-primary", at === i && "brightness-75")} style={{ height: `${100 - y(s.value)}%` }} />}
              </div>
            ))}
          </div>
        ) : (
          <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {lines(slots, (s) => s.target).map((l) => (
              <polyline key={`t${l[0].i}`} points={l.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" className="stroke-slate-500" strokeWidth={2} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            ))}
            {lines(slots, (s) => s.value).map((l) => (
              <polyline key={`v${l[0].i}`} points={l.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        )}
        {kind === "line" &&
          slots.map((s, i) => {
            const dots = slots.length <= 40 || i === index;
            return (
              dots && (
                <div key={s.key} aria-hidden>
                  {s.target && slots.length <= 12 && <div className="pointer-events-none absolute size-2 -translate-1/2 rounded-full border-2 border-slate-500 bg-white" style={{ left: `${x(i)}%`, top: `${y(s.target)}%` }} />}
                  {s.value !== null && <div className={cn("pointer-events-none absolute -translate-1/2 rounded-full bg-primary ring-2 ring-white", i === index ? "size-2.5" : "size-2")} style={{ left: `${x(i)}%`, top: `${y(s.value)}%` }} />}
                </div>
              )
            );
          })}
        {active && kind === "line" && <div className="pointer-events-none absolute inset-y-0 w-px bg-slate-400" style={{ left: `${x(index)}%` }} />}
        {active && (
          <div className="pointer-events-none absolute -top-2 z-10 rounded-md border bg-white px-2 py-1 text-[12px] whitespace-nowrap shadow-sm" style={x(index) > 50 ? { right: `calc(${100 - x(index)}% + 10px)` } : { left: `calc(${x(index)}% + 10px)` }}>
            <div className="text-slate-500">
              {bucketLabel(active.key)}
              {note(active) && `（${note(active)}）`}
            </div>
            <b className="tabular-nums">{active.value === null ? "データなし" : `${fmt(active.value)}${unit}`}</b>
            {active.target ? (
              <div className="text-slate-500 tabular-nums">
                目標 {fmt(active.target)}
                {unit}
              </div>
            ) : null}
          </div>
        )}
      </div>
      <div className="relative mt-2 h-4 text-[11px] text-slate-500" aria-hidden>
        {slots.map(
          (s, i) =>
            i % step === Math.floor(step / 2) && (
              <span key={s.key} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(i)}%` }}>
                {bucketLabel(s.key, true)}
              </span>
            ),
        )}
      </div>
    </div>
  );
}
