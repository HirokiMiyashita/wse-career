import { addDays, diffDays, md } from "./calc";
import type { Milestone, Project, SchedulePatch, Task } from "./types";

/**
 * 日程の変更（ドラッグ）の判定。画面とサーバーで同じ判定を使う。
 *
 * 「重要な変更」＝ 外や本人に約束した日（固定の予定・固定のタスク）に影響するもの
 *   - 固定の主な予定（発売・配信・公演・告知など）が動く
 *   - 固定のタスク（本番・告知など）が動く
 *   - タスクが、間に合わせる予定（固定）の日を過ぎる
 * それ以外（主な予定に間に合う範囲でタスクの日程が動く）は担当者が調整してよい変更。
 */

const FIXED_LABEL = /発売|配信|公開|ワンマン|ライブ|パーティー|告知|発表|本番|公演|ツアー/;

/** 予定の ID（古いデータは並び順から） */
export const milestoneId = (m: Milestone, i: number) => m.id ?? `m${i}`;
export const isFixedMilestone = (m: Milestone) => m.fixed ?? FIXED_LABEL.test(m.label);
export const isFixedTask = (t: Task) => !!t.fixed;

export function findMilestone(p: Project, id: string) {
  const i = p.milestones.findIndex((m, j) => milestoneId(m, j) === id);
  return i < 0 ? null : { m: p.milestones[i], i };
}

/** 後ろにつながるタスク（前のタスクのつながりをたどる）。予定を動かした場合は、その予定に間に合わせるタスクの後ろ */
export function successors(p: Project, from: { taskId?: string; milestoneId?: string }): Task[] {
  const out = new Map<string, Task>();
  const queue: string[] = [];
  if (from.taskId) queue.push(from.taskId);
  if (from.milestoneId) {
    // 予定を動かす：その予定の日に行うタスク（本番など）と、それにつながるタスク
    const hit = findMilestone(p, from.milestoneId);
    if (hit) p.tasks.filter((t) => t.milestone === from.milestoneId && t.start === hit.m.date).forEach((t) => queue.push(t.id) && out.set(t.id, t));
  }
  while (queue.length) {
    const id = queue.shift()!;
    p.tasks.forEach((t) => {
      if (t.deps?.includes(id) && !out.has(t.id) && t.id !== from.taskId) {
        out.set(t.id, t);
        queue.push(t.id);
      }
    });
  }
  return [...out.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** 変更を当てたあとの企画（元のデータは変えない） */
export function applyPatch(p: Project, patch: SchedulePatch): Project {
  const tasks = p.tasks.map((t) => {
    const x = patch.tasks.find((y) => y.id === t.id);
    return x ? { ...t, start: x.start, due: x.due } : t;
  });
  const milestones = p.milestones.map((m, i) => {
    const x = patch.milestones.find((y) => y.id === milestoneId(m, i));
    return x ? { ...m, date: x.date } : m;
  });
  return { ...p, tasks, milestones };
}

export interface ScheduleAssessment {
  important: boolean;
  /** 重要と判定した理由 */
  reasons: string[];
  /** 注意（重要ではないが確認した方がよいこと） */
  warnings: string[];
  /** 変更の要約（変更の記録・判断待ちの題名に使う） */
  lines: string[];
}

/** 日程の変更を判定する */
export function assessSchedule(p: Project, patch: SchedulePatch): ScheduleAssessment {
  const after = applyPatch(p, patch);
  const reasons: string[] = [];
  const warnings: string[] = [];
  const lines: string[] = [];

  patch.milestones.forEach((x) => {
    const hit = findMilestone(p, x.id);
    if (!hit || hit.m.date === x.date) return;
    const d = diffDays(hit.m.date, x.date);
    lines.push(`${hit.m.label}：${md(hit.m.date)} → ${md(x.date)}（${d > 0 ? "+" : ""}${d}日）`);
    if (isFixedMilestone(hit.m)) reasons.push(`固定の予定「${hit.m.label}」が動きます`);
  });
  patch.tasks.forEach((x) => {
    const t = p.tasks.find((y) => y.id === x.id);
    if (!t || (t.start === x.start && t.due === x.due)) return;
    const d = diffDays(t.due, x.due);
    lines.push(`${t.title}：${md(t.start)}〜${md(t.due)} → ${md(x.start)}〜${md(x.due)}（期限${d > 0 ? "+" : ""}${d}日）`);
    if (isFixedTask(t)) reasons.push(`固定のタスク「${t.title}」が動きます`);
  });

  // 変更後に、間に合わせる予定を過ぎるタスク（変更前から過ぎていたものは今回の変更の理由に含めない）
  const late = (q: Project) =>
    new Set(
      q.tasks
        .filter((t) => t.status !== "完了" && t.milestone)
        .filter((t) => {
          const hit = findMilestone(q, t.milestone!);
          return hit && t.due > hit.m.date;
        })
        .map((t) => t.id),
    );
  const lateBefore = late(p);
  late(after).forEach((id) => {
    if (lateBefore.has(id)) return;
    const t = after.tasks.find((x) => x.id === id)!;
    const hit = findMilestone(after, t.milestone!)!;
    const msg = `「${t.title}」が「${hit.m.label}（${md(hit.m.date)}）」に間に合いません`;
    if (isFixedMilestone(hit.m)) reasons.push(msg);
    else warnings.push(msg);
  });
  // 前のタスクより先に始まってしまうタスク（今回動かしたもの・その前後だけ）
  after.tasks.forEach((t) => {
    if (t.status === "完了") return;
    t.deps?.forEach((d) => {
      const before = after.tasks.find((y) => y.id === d);
      if (before && before.status !== "完了" && t.start <= before.due && (patch.tasks.some((y) => y.id === t.id) || patch.tasks.some((y) => y.id === d))) {
        warnings.push(`「${t.title}」が、前のタスク「${before.title}」（${md(before.due)}まで）より先に始まります`);
      }
    });
  });

  return { important: reasons.length > 0, reasons: [...new Set(reasons)], warnings: [...new Set(warnings)], lines };
}

/** タスクを days 日ずらした patch を作る（resize のときは期限だけ） */
export function shiftTask(t: Task, days: number, mode: "move" | "resize" = "move") {
  if (mode === "resize") {
    const due = addDays(t.due, days);
    return { id: t.id, start: t.start, due: due < t.start ? t.start : due };
  }
  return { id: t.id, start: addDays(t.start, days), due: addDays(t.due, days) };
}
