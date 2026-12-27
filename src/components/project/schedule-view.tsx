"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { addDays, md } from "@/lib/domain/calc";
import { assessSchedule, findMilestone, isFixedMilestone, shiftTask, successors } from "@/lib/domain/schedule";
import type { LaneColors } from "@/lib/domain/template";
import type { Artist, Project, SchedulePatch } from "@/lib/domain/types";
import { Modal } from "@/components/app/overlay";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Gantt, type MoveRequest } from "./gantt";
import { TaskSheet, type Assignee } from "./task-board";

/**
 * スケジュール：
 *   - 棒をクリックすると、画面はスケジュールのまま右にタスクの詳細を開く
 *   - 棒・主な予定をドラッグすると日程を動かせる（離すと、後ろにつながるタスクを一緒にずらすか選ぶ）
 *   - 主な予定をクリックすると「固定」を切り替えられる
 */
export function ScheduleView({ project, artistName, scope, assignees, now, initialTask, colors }: { project: Project; artistName: string; scope: Artist["plan"]["scope"]; assignees: Assignee[]; now: string; initialTask: string | null; colors?: LaneColors }) {
  const router = useRouter();
  const pathname = usePathname();
  const [openId, setOpenId] = useState<string | null>(initialTask);
  const [move, setMove] = useState<MoveRequest | null>(null);
  const [milestone, setMilestone] = useState<string | null>(null);
  const task = project.tasks.find((t) => t.id === openId) ?? null;

  function open(id: string | null) {
    setOpenId(id);
    router.replace(id ? `${pathname}?task=${id}` : pathname, { scroll: false });
  }

  return (
    <>
      <Note className="mb-3">
        棒や主な予定（◯）はドラッグで動かせます（棒の右端で期限だけを延び縮み）。🔒 は固定（発売日・公演日など、外や本人に約束した日）です。固定の予定に影響する変更は「判断待ち」に上がります。
      </Note>
      {/* 右ペインを開いている間は、ガントがペインの下に隠れないよう幅を詰める */}
      <div className={cn("transition-[padding] duration-200", task && "lg:pr-[496px]")}>
        <Gantt project={project} now={now} colors={colors} onOpenTask={open} selectedId={openId} onMove={setMove} onMilestoneClick={setMilestone} />
      </div>
      <TaskSheet project={project} artistName={artistName} scope={scope} assignees={assignees} now={now} task={task} onOpen={open} modal={false} />
      {move && <MoveDialog key={`${move.kind}${move.id}${move.days}${move.mode}`} project={project} req={move} onClose={() => setMove(null)} />}
      {milestone && <MilestoneDialog project={project} id={milestone} onClose={() => setMilestone(null)} />}
    </>
  );
}

/** ドラッグして離したとき：後ろにつながるタスクを一緒にずらすかを選び、重要かどうかを確かめて反映する */
function MoveDialog({ project: p, req, onClose }: { project: Project; req: MoveRequest; onClose: () => void }) {
  const { run, pending } = useAction();
  const t = req.kind === "task" ? p.tasks.find((x) => x.id === req.id) : undefined;
  const ms = req.kind === "milestone" ? findMilestone(p, req.id) : null;
  const primary = t ? shiftTask(t, req.days, req.mode) : null;
  // 後ろのタスクは、元のタスクの期限がずれた日数だけずらす
  const shift = t && primary ? Math.round((new Date(primary.due).getTime() - new Date(t.due).getTime()) / 86400000) : req.days;
  const after = successors(p, t ? { taskId: t.id } : { milestoneId: req.id }).filter((x) => x.status !== "完了");
  // 既定：固定でないタスクは一緒にずらす。予定を動かすときは、その日に行うタスク（本番など）も一緒にずらす
  const [chosen, setChosen] = useState<string[]>(() => after.filter((x) => !x.fixed || (ms && x.milestone === req.id && x.start === ms.m.date)).map((x) => x.id));

  const patch: SchedulePatch = {
    tasks: [...(primary ? [primary] : []), ...after.filter((x) => chosen.includes(x.id)).map((x) => shiftTask(x, shift))],
    milestones: ms ? [{ id: req.id, date: addDays(ms.m.date, req.days) }] : [],
  };
  const a = assessSchedule(p, patch);
  const beforeApproval = p.phase < 3;
  const name = t ? t.title : (ms?.m.label ?? "");

  function submit() {
    run(
      () => client.projects.moveSchedule({ projectId: p.id, ...patch }),
      (r) =>
        r.result === "pending"
          ? "重要な変更のため「判断待ち」に上げました。本人＋WSの承認がそろうと日程に反映されます"
          : r.result === "recorded"
            ? "日程を変更し、変更として記録しました"
            : "日程を変更しました",
    ).then((r) => {
      if (r) onClose();
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="日程を変更"
      sub={`${name} を ${shift > 0 ? `${shift}日 後ろ` : `${-shift}日 前`}に${req.mode === "resize" ? "（期限だけ）" : ""}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button onClick={submit} disabled={pending || !a.lines.length}>
            {beforeApproval ? "反映する" : a.important ? "判断待ちに上げる" : "反映して記録する"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[13px]">
        {after.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-600">後ろにつながるタスク（一緒にずらすものを選ぶ）</div>
            <div className="max-h-56 space-y-1 overflow-auto rounded-lg border p-2">
              {after.map((x) => (
                <label key={x.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50">
                  <input type="checkbox" checked={chosen.includes(x.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, x.id] : chosen.filter((y) => y !== x.id))} />
                  <span className="min-w-0 flex-1 truncate">{x.title}</span>
                  {x.fixed && <span className="text-[11px] text-slate-500">🔒 固定</span>}
                  <span className="whitespace-nowrap text-[11.5px] text-muted-foreground">
                    {md(x.start)}〜{md(x.due)}
                    {chosen.includes(x.id) && ` → ${md(addDays(x.start, shift))}〜${md(addDays(x.due, shift))}`}
                  </span>
                </label>
              ))}
            </div>
            <div className="mt-1 text-[11.5px] text-muted-foreground">外したタスクは今の日程のままです（間の作業を詰めて吸収する場合など）</div>
          </div>
        )}
        <div>
          <div className="mb-1.5 text-xs font-semibold text-slate-600">変わる日程</div>
          <ul className="space-y-0.5 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px]">
            {a.lines.map((l) => (
              <li key={l}>・{l}</li>
            ))}
          </ul>
        </div>
        {a.warnings.length > 0 && (
          <Note tone="warn">
            {a.warnings.map((w) => (
              <div key={w}>・{w}</div>
            ))}
          </Note>
        )}
        {beforeApproval ? (
          <Note>共同承認の前なので、そのまま反映します（変更の記録はしません）。</Note>
        ) : a.important ? (
          <Note tone="warn">
            <b>本人＋WSで判断する変更です</b>
            {a.reasons.map((r) => (
              <div key={r}>・{r}</div>
            ))}
            <div className="mt-1">いまは反映せず「判断待ち」に上げます。承認がそろった時点で日程に反映されます。</div>
          </Note>
        ) : (
          <Note>
            <b>担当者が調整できる変更です</b>
            <br />
            固定の予定（発売日・公演日など）に影響しないので、反映して「変更」に記録します。
          </Note>
        )}
      </div>
    </Modal>
  );
}

/** 主な予定をクリックしたとき：固定の切り替え */
function MilestoneDialog({ project: p, id, onClose }: { project: Project; id: string; onClose: () => void }) {
  const { run, pending } = useAction();
  const hit = findMilestone(p, id);
  if (!hit) return null;
  const fixed = isFixedMilestone(hit.m);
  return (
    <Modal
      open
      onClose={onClose}
      title={hit.m.label}
      sub={`${md(hit.m.date)} の予定`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            閉じる
          </Button>
          <Button
            disabled={pending}
            onClick={() => run(() => client.projects.setFixed({ projectId: p.id, milestoneId: id, fixed: !fixed }), fixed ? "固定を外しました" : "固定にしました").then((r) => r && onClose())}
          >
            {fixed ? "固定を外す" : "固定にする"}
          </Button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed text-slate-600">
        {fixed ? "🔒 固定の予定です。" : "固定ではない予定です。"}
        固定にすると、この予定が動く変更や、この予定に間に合わなくなる変更は「重要な変更」として、本人＋WSの判断待ちに上がります。発売日・公演日・告知日など、外や本人に約束した日を固定にします。
        <div className="mt-2 text-[12px] text-muted-foreground">日付を変えるときは、◯をドラッグしてください。</div>
      </div>
    </Modal>
  );
}
