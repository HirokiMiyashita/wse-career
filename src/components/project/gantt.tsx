"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { addDays, diffDays, isLate, md, parseDate, toISO } from "@/lib/domain/calc";
import { WORKSTREAMS } from "@/lib/domain/constants";
import type { LaneColors } from "@/lib/domain/template";
import type { Project, Task, WorkstreamKey } from "@/lib/domain/types";
import { isFixedMilestone, milestoneId, shiftTask } from "@/lib/domain/schedule";
import { cn } from "@/lib/utils";

const BAR: Record<Task["status"], string> = {
  未着手: "bg-slate-100 border-l-slate-400",
  進行中: "bg-indigo-50 border-l-indigo-600",
  確認待ち: "bg-amber-50 border-l-amber-500",
  完了: "bg-emerald-50 border-l-emerald-600",
  保留: "bg-[repeating-linear-gradient(135deg,#f1f5f9_0_5px,#fff_5px_10px)] border-l-slate-400",
};
/** 行の色で塗る棒の地の色（白に混ぜて薄くする。文字は黒のまま読める濃さ） */
export const laneTint = (color: string) => `color-mix(in srgb, ${color} 24%, white)`;

/** 1行に重ならないように詰める */
function pack(rows: [number, number][][], a: number, b: number) {
  let r = rows.findIndex((row) => row.every(([s, e]) => b <= s || a >= e));
  if (r < 0) {
    r = rows.length;
    rows.push([]);
  }
  rows[r].push([a, b]);
  return r;
}

export interface MoveRequest {
  kind: "task" | "milestone";
  id: string;
  mode: "move" | "resize";
  days: number;
}
/** 流れの行を右クリックした場所（その行の流れと日付、画面上の位置） */
export interface LaneMenuRequest {
  ws: WorkstreamKey;
  date: string;
  x: number;
  y: number;
}
type Drag = MoveRequest & { x0: number; ppd: number; moved: boolean };

/**
 * 企画のガントチャート：上段に主な予定、下に6つの流れ。
 * 棒をクリックするとタスク詳細、onMove があれば棒・予定をドラッグして日程を動かせる（右端で期限だけ延び縮み）
 */
export function Gantt({
  project: p,
  now,
  onOpenTask,
  selectedId,
  onMove,
  onMilestoneClick,
  colors = {},
  onLaneMenu,
  movableMilestones = true,
  allLanes = false,
}: {
  project: Project;
  /** 行（企画・音源など）ごとの色。計画テンプレートで設定する */
  colors?: LaneColors;
  now: string;
  onOpenTask?: (id: string) => void;
  selectedId?: string | null;
  onMove?: (req: MoveRequest) => void;
  onMilestoneClick?: (id: string) => void;
  /** 流れの行を右クリックしたとき（そこにタスクを作るなど） */
  onLaneMenu?: (req: LaneMenuRequest) => void;
  /** false なら主な予定はドラッグできない（タスクだけ動かす） */
  movableMilestones?: boolean;
  /** true ならタスクのない流れの行も出す */
  allLanes?: boolean;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const handlers = useRef({ onMove, onOpenTask, onMilestoneClick });
  useEffect(() => {
    handlers.current = { onMove, onOpenTask, onMilestoneClick };
  });
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const next = { ...d, days: Math.round((e.clientX - d.x0) / d.ppd), moved: d.moved || Math.abs(e.clientX - d.x0) > 4 };
      dragRef.current = next;
      setDrag(next);
    };
    const up = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      const h = handlers.current;
      if (!d.moved) {
        if (d.kind === "task") h.onOpenTask?.(d.id);
        else h.onMilestoneClick?.(d.id);
      } else if (d.days !== 0) h.onMove?.({ kind: d.kind, id: d.id, mode: d.mode, days: d.days });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [dragging]);
  const dates = [...p.tasks.flatMap((t) => [t.start, t.due]), ...p.milestones.map((m) => m.date)].map(parseDate);
  const mn = new Date(Math.min(...dates.map((d) => d.getTime())));
  const mx = new Date(Math.max(...dates.map((d) => d.getTime())));
  const start = toISO(new Date(mn.getFullYear(), mn.getMonth(), 1));
  const end = toISO(new Date(mx.getFullYear(), mx.getMonth() + 1, 1));
  const span = diffDays(start, end);
  const X = (s: string) => (diffDays(start, s) / span) * 100;
  const months: string[] = [];
  for (let d = parseDate(start); toISO(d) < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(toISO(d));
  function begin(e: React.PointerEvent, kind: Drag["kind"], id: string, mode: Drag["mode"]) {
    if (!onMove || e.button !== 0 || (kind === "milestone" && !movableMilestones)) return;
    e.preventDefault();
    e.stopPropagation();
    const lane = (e.currentTarget as HTMLElement).closest("[data-lane]") as HTMLElement | null;
    const ppd = (lane?.getBoundingClientRect().width ?? 1000) / span;
    const d = { kind, id, mode, days: 0, x0: e.clientX, ppd, moved: false };
    dragRef.current = d;
    setDrag(d);
  }
  /** ドラッグ中の日付（ドラッグしていないものはそのまま） */
  const effTask = (t: Task) => (drag?.kind === "task" && drag.id === t.id && drag.days ? { ...t, ...shiftTask(t, drag.days, drag.mode) } : t);
  const effDate = (id: string, date: string) => (drag?.kind === "milestone" && drag.id === id && drag.days ? addDays(date, drag.days) : date);
  const delta = drag?.moved && drag.days ? `（${drag.days > 0 ? "+" : ""}${drag.days}日）` : "";

  // ラベルの幅を日数に換算（エリア幅およそ 1000px 想定）
  const dpc = (11.5 * span) / 1000;

  const msRows: [number, number][][] = [];
  const ms = p.milestones.map((m0, i) => {
    const id = milestoneId(m0, i);
    const m = { ...m0, date: effDate(id, m0.date) };
    const x0 = diffDays(start, m.date);
    const need = (m.label.length + 5) * dpc + 3;
    const right = X(m.date) > 78;
    return { m, id, fixed: isFixedMilestone(m0), right, row: pack(msRows, right ? x0 - need : x0 - 1, right ? x0 + 1 : x0 + need) };
  });
  const lanes = WORKSTREAMS.map((w) => {
    const ts = p.tasks.filter((t) => t.ws === w.key).sort((a, b) => a.start.localeCompare(b.start));
    const rows: [number, number][][] = [];
    const bars = ts.map((t) => {
      const days = diffDays(t.start, t.due) + 1;
      const need = t.title.length * dpc + 4;
      const inside = days >= need;
      const x0 = diffDays(start, t.start);
      const left = !inside && X(t.due) > 72;
      let a = x0;
      let b = x0 + days;
      if (!inside) {
        if (left) a -= need;
        else b += need;
      }
      return { t, inside, left, row: pack(rows, a - 2, b + 3) };
    });
    return { w, bars, rowCount: Math.max(1, rows.length) };
  }).filter((l) => allLanes || l.bars.length);
  /** 行の中のクリック位置 → 日付 */
  function laneMenu(e: React.MouseEvent<HTMLElement>, ws: WorkstreamKey) {
    if (!onLaneMenu) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const day = Math.max(0, Math.min(span - 1, Math.floor(((e.clientX - r.left) / r.width) * span)));
    onLaneMenu({ ws, date: addDays(start, day), x: e.clientX, y: e.clientY });
  }
  const tx = X(now);

  return (
    <>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <div className="relative min-w-[960px]">
          <div className="grid h-9 grid-cols-[150px_1fr] border-b bg-slate-50">
            <div className="border-r border-slate-100" />
            <div className="relative">
              {months.map((d) => {
                const dt = parseDate(d);
                return (
                  <div key={d} className="absolute inset-y-0 border-l border-slate-100 px-1.5 py-2 text-[11.5px] font-semibold text-muted-foreground" style={{ left: `${X(d)}%` }}>
                    {dt.getMonth() === 0 || d === start ? `${dt.getFullYear()}年` : ""}
                    {dt.getMonth() + 1}月
                  </div>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-[150px_1fr] border-b border-slate-100 bg-slate-50/60" style={{ minHeight: Math.max(1, msRows.length) * 28 + 14 }}>
            <div className="border-r border-slate-100 px-3.5 py-2.5 text-[13px] font-bold">
              主な予定<span className="block text-[11px] font-normal text-muted-foreground">公開・撮影・告知・公演</span>
            </div>
            <div className="relative" data-lane>
              {ms.map(({ m, id, fixed, right, row }) => {
                const x = X(m.date);
                const top = 10 + row * 28;
                const active = drag?.kind === "milestone" && drag.id === id && drag.moved;
                return (
                  <div
                    key={id}
                    onPointerDown={(e) => begin(e, "milestone", id, "move")}
                    title={onMove && movableMilestones ? `ドラッグで日付を動かせます。クリックで固定の切り替え${fixed ? "（固定）" : ""}` : undefined}
                    className={cn(onMove && movableMilestones && "cursor-grab touch-none select-none", active && "cursor-grabbing")}
                  >
                    <span className={cn("absolute size-3 -translate-x-1/2 rounded-full border-2 border-white ring-[1.5px]", fixed ? "ring-slate-800" : "ring-slate-400", m.date >= now ? "bg-white" : "bg-slate-800", active && "ring-primary")} style={{ left: `${x}%`, top: top + 2 }} />
                    <span className={cn("absolute whitespace-nowrap text-[11.5px] leading-tight", active && "font-semibold text-primary")} style={right ? { right: `${100 - x}%`, paddingRight: 10, top } : { left: `${x}%`, paddingLeft: 10, top }}>
                      <b>{md(m.date)}</b> {m.label}
                      {fixed && <span className="ml-1 text-[10px] text-slate-400" aria-label="固定">🔒</span>}
                      {active && delta}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          {lanes.map(({ w, bars, rowCount }) => (
            <div key={w.key} className="grid grid-cols-[150px_1fr] border-b border-slate-100 last:border-b-0" style={{ minHeight: rowCount * 28 + 16 }}>
              <div className="border-r border-slate-100 px-3.5 py-2.5 text-[13px] font-bold" style={colors[w.key] ? { boxShadow: `inset 4px 0 0 ${colors[w.key]}` } : undefined}>
                {w.name}
                <span className="mt-0.5 block text-[11px] font-normal leading-snug text-muted-foreground">{w.role}</span>
              </div>
              <div className="relative" data-lane onContextMenu={(e) => laneMenu(e, w.key)} title={onLaneMenu && !bars.length ? "右クリックでタスクを追加" : undefined}>
                {bars.map(({ t: t0, inside, left, row }) => {
                  const t = effTask(t0);
                  const active = drag?.kind === "task" && drag.id === t.id && drag.moved;
                  const x = X(t.start);
                  const width = Math.max(X(addDays(t.due, 1)) - x, 0.8);
                  const top = 8 + row * 28;
                  const href = `/dashboard/projects/${p.id}/tasks?task=${t.id}`;
                  // スケジュールの画面のまま、右にタスクの詳細を開く（onOpenTask がないときはタスク画面へ移動）
                  // クリック（ポインター）は pointerup で開く。キーボード（Enter）のときだけここで開く
                  const open = onOpenTask
                    ? (e: React.MouseEvent) => {
                        e.preventDefault();
                        if (e.detail === 0 || !onMove) onOpenTask(t.id);
                      }
                    : undefined;
                  // 棒の外に出ているタスク名は、ドラッグせずクリックで開く
                  const openLabel = onOpenTask
                    ? (e: React.MouseEvent) => {
                        e.preventDefault();
                        onOpenTask(t.id);
                      }
                    : undefined;
                  return (
                    <div key={t.id}>
                      <Link
                        href={href}
                        onClick={open}
                        onPointerDown={(e) => begin(e, "task", t.id, "move")}
                        draggable={false}
                        title={`${t.title}（${md(t.start)}〜${md(t.due)}）`}
                        className={cn(
                          "absolute z-[2] h-[22px] overflow-hidden text-ellipsis whitespace-nowrap rounded-md border-l-[3px] px-2 text-[11.5px] leading-[22px] hover:brightness-95",
                          BAR[t.status],
                          isLate(t, now) && "shadow-[inset_0_0_0_1.5px_#dc2626]",
                          t.group && "outline-2 outline-offset-1 outline-dashed outline-indigo-500",
                          selectedId === t.id && "ring-2 ring-primary ring-offset-1",
                          onMove && "cursor-grab touch-none select-none",
                          active && "z-[5] cursor-grabbing ring-2 ring-primary",
                          t.fixed && "border-l-slate-800",
                        )}
                        style={{ left: `${x}%`, width: `${width}%`, top, ...(colors[w.key] && t.status !== "保留" ? { background: laneTint(colors[w.key]!) } : {}) }}
                      >
                        {inside ? t.title : ""}
                        {onMove && !t.fixed && (
                          <span
                            onPointerDown={(e) => begin(e, "task", t.id, "resize")}
                            className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-primary/30"
                            title="ドラッグで期限だけを延ばす・縮める"
                          />
                        )}
                      </Link>
                      {active && (
                        <span className="pointer-events-none absolute z-[6] -translate-y-full whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white" style={{ left: `${x}%`, top: top - 2 }}>
                          {md(t.start)}〜{md(t.due)}
                          {delta}
                        </span>
                      )}
                      {!inside && (
                        <Link href={href} onClick={openLabel} className={cn("absolute whitespace-nowrap px-1.5 text-[11.5px] leading-[22px] text-slate-500 hover:text-primary", selectedId === t.id && "font-semibold text-primary")} style={left ? { right: `${100 - x}%`, top } : { left: `${x + width}%`, top }}>
                          {t.title}
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="pointer-events-none absolute bottom-0 left-[150px] right-0 top-9">
            {months.map((d) => (
              <div key={d} className="absolute inset-y-0 border-l border-slate-100" style={{ left: `${X(d)}%` }} />
            ))}
            {tx >= 0 && tx <= 100 && (
              <div className="absolute inset-y-0 z-[3] border-l-2 border-red-600" style={{ left: `${tx}%` }}>
                <span className="absolute bottom-1.5 left-1 whitespace-nowrap rounded bg-white px-1 text-[10.5px] font-bold text-red-600">今日</span>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-3.5 text-xs text-slate-500">
        {Object.keys(colors).length > 0 && <span>棒の左端の色＝状態</span>}
        {(
          [
            ["未着手", "bg-slate-100 border-l-slate-400"],
            ["進行中", "bg-indigo-50 border-l-indigo-600"],
            ["確認待ち", "bg-amber-50 border-l-amber-500"],
            ["完了", "bg-emerald-50 border-l-emerald-600"],
          ] as const
        ).map(([l, c]) => (
          <span key={l} className="inline-flex items-center gap-1.5">
            <i className={cn("inline-block h-3 w-[22px] rounded-sm border-l-[3px]", c)} />
            {l}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-3 w-[22px] rounded-sm shadow-[inset_0_0_0_1.5px_#dc2626]" />
          遅れ
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-3 w-[22px] rounded-sm outline-2 outline-offset-1 outline-dashed outline-indigo-500" />
          まとめて実施（共通撮影）
        </span>
      </div>
    </>
  );
}
