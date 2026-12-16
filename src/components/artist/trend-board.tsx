"use client";

import { useState } from "react";
import { fmt, ymd } from "@/lib/domain/calc";
import { bucketLabel, keysBetween, UNITS, type Bucket, type Trend, type Unit } from "@/lib/domain/trends";
import { TrendChart, type Slot } from "@/components/artist/trend-chart";
import { cn } from "@/lib/utils";

type Targets = Record<"month" | "year", { key: string; value: number }[]>;

/** 表示する長さ（日・月・年の数）。null は全期間 */
const SPANS: Record<Unit, { n: number | null; label: string }[]> = {
  day: [
    { n: 30, label: "30日" },
    { n: 90, label: "90日" },
    { n: 365, label: "1年" },
  ],
  month: [
    { n: 12, label: "1年" },
    { n: 24, label: "2年" },
    { n: null, label: "全期間" },
  ],
  year: [{ n: null, label: "全期間" }],
};
/** 目標の線は、いまより先をこの数まで出す */
const AHEAD = { month: 6, year: 5 };

function Buttons<T>({ label, items, value, onPick }: { label: string; items: { value: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      {items.map((x) => (
        <button
          key={x.label}
          type="button"
          aria-pressed={value === x.value}
          onClick={() => onPick(x.value)}
          className={cn("rounded-lg border px-3 py-1.5 text-[12.5px]", value === x.value ? "border-primary bg-accent font-semibold text-accent-foreground" : "bg-white text-slate-600 hover:border-slate-400")}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

/** 抜けている期間も場所をあけて並べ、目標があれば重ねる */
function slotsOf(buckets: Bucket[], unit: Unit, n: number | null, targets?: { key: string; value: number }[]): Slot[] {
  if (!buckets.length) return [];
  const by = new Map(buckets.map((b) => [b.key, b]));
  const goal = new Map(targets?.map((t) => [t.key, t.value]));
  const last = buckets[buckets.length - 1].key;
  const past = keysBetween(buckets[0].key, last, unit).slice(n === null ? 0 : -n);
  const ahead = unit === "day" ? [] : (targets ?? []).filter((t) => t.key > last).slice(0, AHEAD[unit]);
  return [...past, ...ahead.map((t) => t.key)].map((key) => {
    const b = by.get(key);
    return { key, value: b?.value ?? null, estimated: b?.estimated, partial: b?.partial, target: goal.get(key) ?? null };
  });
}

function Diff({ now, before }: { now: number; before: number }) {
  const d = now - before;
  const sign = Math.sign(d);
  return (
    <span className={cn("tabular-nums", sign > 0 ? "text-emerald-700" : sign < 0 ? "text-red-700" : "text-slate-500")}>
      {sign > 0 ? "▲ +" : sign < 0 ? "▼ −" : "± "}
      {fmt(Math.abs(d))}
      {before > 0 && `（${((Math.abs(d) / before) * 100).toFixed(1)}%）`}
    </span>
  );
}

function TrendCard({ title, hint, trend, kind, suffix, unit, n, targets, empty }: { title: string; hint: string; trend: Trend; kind: "line" | "bar"; suffix: string; unit: Unit; n: number | null; targets?: Targets; empty: string }) {
  const buckets = trend[unit];
  const goal = unit === "day" ? undefined : targets?.[unit];
  const slots = slotsOf(buckets, unit, n, goal);
  // 合計は、途中の月・年を前の期間と比べると必ず少なく見えるので、そろっている期間で比べる
  const full = kind === "bar" ? buckets.filter((b) => !b.partial) : buckets;
  const shown = full.at(-1) ?? buckets.at(-1);
  const before = full.at(-2);
  const running = kind === "bar" && buckets.at(-1)?.partial && buckets.at(-1) !== shown ? buckets.at(-1) : null;
  return (
    <section className="min-w-0 rounded-xl border bg-card p-5 shadow-xs">
      <h2 className="text-[14px] font-bold">{title}</h2>
      <p className="text-[11.5px] text-slate-500">{hint}</p>
      {!shown ? (
        <p className="py-16 text-center text-[12.5px] text-slate-500">{empty}</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-[12.5px] text-slate-500">{kind === "line" && trend.last ? `${ymd(trend.last)} 時点` : `${bucketLabel(shown.key)}${shown.partial ? "（途中まで）" : ""}`}</span>
            <span className="text-[26px] font-bold tracking-tight">
              {fmt(shown.value)}
              <span className="ml-0.5 text-[13px] font-medium text-slate-500">{suffix}</span>
            </span>
            {before && (
              <span className="text-[12.5px] text-slate-500">
                {bucketLabel(before.key)}
                {kind === "line" && unit !== "day" ? "末" : ""}から <Diff now={shown.value} before={before.value} />
              </span>
            )}
            {running && (
              <span className="text-[12.5px] text-slate-500">
                {bucketLabel(running.key)}は{trend.last && ymd(trend.last)}までで {fmt(running.value)}
                {suffix}
              </span>
            )}
          </div>
          <TrendChart key={`${unit}${n}`} slots={slots} kind={kind} unit={suffix} label={title} />
          {(slots.some((s) => s.target) || (kind === "bar" && slots.some((s) => s.partial || s.estimated))) && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-500">
              {slots.some((s) => s.target) && (
                <>
                  <span className="flex items-center gap-1.5">
                    <i className="w-5 border-t-2 border-primary" />
                    実績
                  </span>
                  <span className="flex items-center gap-1.5">
                    <i className="w-5 border-t-2 border-dashed border-slate-500" />
                    目標
                  </span>
                </>
              )}
              {kind === "bar" && slots.some((s) => s.partial || s.estimated) && (
                <span className="flex items-center gap-1.5">
                  <i className="size-2.5 rounded-sm bg-primary/40" />
                  途中までの期間、または推定を含む値
                </span>
              )}
            </div>
          )}
          <details className="mt-3 text-[12.5px]">
            <summary className="cursor-pointer text-slate-600">表で見る</summary>
            <div className="mt-2 max-h-72 overflow-y-auto">
              <table className="w-full">
                <tbody>
                  {slots
                    .filter((s) => s.value !== null || s.target)
                    .reverse()
                    .map((s) => (
                      <tr key={s.key} className="border-b last:border-0">
                        <td className="py-1.5">
                          {bucketLabel(s.key)}
                          <span className="ml-1.5 text-[11.5px] text-slate-400">{[kind === "bar" && s.partial && "途中まで", s.estimated && "推定を含む"].filter(Boolean).join("・")}</span>
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{s.value === null ? "—" : `${fmt(s.value)}${suffix}`}</td>
                        {goal && <td className="py-1.5 text-right text-slate-500 tabular-nums">{s.target ? `目標 ${fmt(s.target)}${suffix}` : ""}</td>}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

/** 月間リスナーと再生数を、日・月・年で見る */
export function TrendBoard({ listeners, plays, targets, streams }: { listeners: Trend; plays: { key: string; label: string; trend: Trend }[]; targets?: Targets; streams?: { tracks: number; share: number } }) {
  const [unit, setUnit] = useState<Unit>("month");
  const [span, setSpan] = useState<Record<Unit, number | null>>({ day: 90, month: 24, year: null });
  const hints: Record<string, string> = {
    spotify_daily_streams: streams ? `主な${streams.tracks}曲の合計（全曲の累計再生数の約${streams.share}%）。客演曲も含みます` : "主な曲の合計。客演曲も含みます",
    youtube_daily_views: "YouTube の公式アーティストとしての再生数",
  };
  return (
    <div className="mb-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Buttons label="グラフの単位" items={UNITS.map((u) => ({ value: u.key, label: u.label }))} value={unit} onPick={setUnit} />
        {SPANS[unit].length > 1 && <Buttons label="グラフの期間" items={SPANS[unit].map((s) => ({ value: s.n, label: s.label }))} value={span[unit]} onPick={(n) => setSpan({ ...span, [unit]: n })} />}
      </div>
      <TrendCard title="Spotify 月間リスナー" hint={`直近28日に聴いた人数。${unit === "day" ? "その日の値" : unit === "month" ? "月の最後の値" : "年の最後の値"}で比べます`} trend={listeners} kind="line" suffix="人" unit={unit} n={span[unit]} targets={targets} empty="月間リスナーのデータがありません" />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {plays.map((p) => (
          <TrendCard key={p.key} title={`${p.label} 再生数`} hint={hints[p.key] ?? ""} trend={p.trend} kind="bar" suffix="回" unit={unit} n={span[unit]} empty="データがありません。まだ取り込んでいないときは「いま取り込む」を押してください" />
        ))}
      </div>
    </div>
  );
}
