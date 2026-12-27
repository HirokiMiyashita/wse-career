"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { isLate, md, taskInfo } from "@/lib/domain/calc";
import { BOARD_COLUMNS, PEOPLE, TASK_STATUSES, WORKSTREAMS, WS_NAME, isExternalExec, personName } from "@/lib/domain/constants";
import { scopeNote, scopeNoteLabel } from "@/lib/domain/scope-check";
import type { Project, ScopeLevel, Task, TaskStatus } from "@/lib/domain/types";
import { Modal, Sheet } from "@/components/app/overlay";
import { Note, Pill, Tag, TaskStatusPill, statusTone } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";
import { ChangeButton } from "./change-dialog";
import { findMilestone, isFixedMilestone } from "@/lib/domain/schedule";

export interface Assignee {
  id: string;
  name: string;
}

/** 実行タグ：外部パートナーは「外部」と分かるように表示 */
function ExecTag({ exec, artistName }: { exec: string; artistName: string }) {
  return <Tag variant={isExternalExec(exec) ? "white" : "default"}>{isExternalExec(exec) ? `外部：${personName(exec)}` : personName(exec, artistName)}</Tag>;
}

/** タスク：ボード（ドラッグで状態変更）と流れ別リスト、詳細パネル（その場で編集） */
type Scope = Record<string, ScopeLevel> | null;

/** 業務範囲の注意のタグ。担当外の業務を WS が実行することになっているときは、目立つ色にする */
function ScopeTag({ task, scope, long }: { task: Task; scope: Scope; long?: boolean }) {
  const n = scopeNote(task, scope);
  if (!n) return null;
  return (
    <Tag variant="dashed" className={n.conflict ? "border-amber-400 bg-amber-50 text-amber-800" : undefined}>
      {scopeNoteLabel(n)}
      {long && (n.item ? `：${n.item}` : "（WSの標準業務外）")}
    </Tag>
  );
}

export function TaskBoard({ project, artistName, scope, assignees, now, initialTask }: { project: Project; artistName: string; scope: Scope; assignees: Assignee[]; now: string; initialTask: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [view, setView] = useState<"board" | "list">("board");
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialTask);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const { run } = useAction();
  const open = project.tasks.find((t) => t.id === openId) ?? null;
  const owner = (id: string | null | undefined) => (id ? (assignees.find((a) => a.id === id)?.name ?? "（退出したメンバー）") : null);

  function openTask(id: string | null) {
    setOpenId(id);
    router.replace(id ? `${pathname}?task=${id}` : pathname);
  }
  function drop(e: React.DragEvent, status: TaskStatus) {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/plain");
    const t = project.tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    run(() => client.projects.updateTask({ projectId: project.id, taskId: id, patch: { status } }), `「${t.title}」を${status}にしました`);
  }

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-[9px] border bg-muted p-0.5">
          {(
            [
              ["board", "ボード"],
              ["list", "流れ別リスト"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setView(k)} className={cn("h-7 rounded-[7px] px-3 text-[12.5px] font-semibold", view === k ? "bg-card text-foreground shadow-sm" : "text-slate-500")}>
              {l}
            </button>
          ))}
        </div>
        <span className="flex items-center gap-3">
          <span className="text-[12.5px] text-muted-foreground">{view === "board" ? "カードをドラッグして状態を変えられます" : "クリックで詳細と編集"}</span>
          <AddTaskButton project={project} artistName={artistName} />
        </span>
      </div>

      {view === "board" ? (
        <div className="grid gap-3 overflow-x-auto pb-1.5" style={{ gridTemplateColumns: "repeat(4, minmax(220px, 1fr))" }}>
          {BOARD_COLUMNS.map((s) => {
            const ts = project.tasks.filter((t) => t.status === s || (s === "未着手" && t.status === "保留")).sort((a, b) => a.due.localeCompare(b.due));
            const shown = s === "未着手" && !showAll ? ts.slice(0, 6) : ts;
            return (
              <div
                key={s}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(s);
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => drop(e, s)}
                className={cn("min-h-[420px] rounded-xl p-2.5 transition-colors", over === s ? "bg-indigo-100" : "bg-slate-100")}
              >
                <h4 className="flex items-center gap-2 px-1 pb-2.5 pt-1 text-[13px]">
                  <Pill tone={statusTone(s)}>{s}</Pill>
                  <span className="ml-auto text-xs font-medium text-muted-foreground">{ts.length}件</span>
                </h4>
                {shown.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
                    onClick={() => openTask(t.id)}
                    className="mb-2 cursor-grab rounded-[10px] border bg-card px-3 py-2.5 shadow-xs hover:border-indigo-200"
                  >
                    <div className="flex flex-wrap gap-1">
                      <Tag>{WS_NAME[t.ws]}</Tag>
                      {isExternalExec(t.exec) && <ExecTag exec={t.exec} artistName={artistName} />}
                      {t.status === "保留" && <Tag variant="dashed">保留</Tag>}
                      {t.group && <Tag variant="primary">まとめて実施</Tag>}
                    </div>
                    <div className="mb-2 mt-1 text-[13px] font-semibold leading-snug">{t.title}</div>
                    <div className="flex items-center justify-between gap-1.5 text-[11.5px] text-slate-500">
                      <span className={cn(!t.assignee && "text-amber-700")}>{owner(t.assignee) ?? "担当 未割当"}</span>
                      <span className={cn(isLate(t, now) && "font-bold text-red-600")}>
                        {isLate(t, now) ? "遅れ " : ""}
                        {md(t.due)}
                      </span>
                    </div>
                  </div>
                ))}
                {s === "未着手" && ts.length > 6 && (
                  <button onClick={() => setShowAll(!showAll)} className="h-9 w-full rounded-[10px] border-[1.5px] border-dashed border-slate-300 text-[12.5px] font-semibold text-slate-500 hover:border-primary hover:bg-white hover:text-primary">
                    {showAll ? "期限の近い6件だけ表示" : `残り${ts.length - 6}件を表示（期限が先のもの）`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-slate-50 text-left text-xs text-muted-foreground">
                {["タスク", "担当", "実行", "承認", "期間", "状態", "必要情報"].map((h) => (
                  <th key={h} className="whitespace-nowrap border-b px-3.5 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {WORKSTREAMS.map((w) => {
                const ts = project.tasks.filter((t) => t.ws === w.key);
                if (!ts.length) return null;
                return [
                  <tr key={w.key} className="bg-slate-50">
                    <td colSpan={7} className="px-3.5 py-2 text-[12.5px] font-bold text-slate-600">
                      {w.name}
                      <span className="ml-2.5 font-normal text-muted-foreground">{w.role}</span>
                    </td>
                  </tr>,
                  ...ts.map((t) => {
                    const info = taskInfo(t);
                    return (
                      <tr key={t.id} onClick={() => openTask(t.id)} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50">
                        <td className="px-3.5 py-2.5">
                          <b>{t.title}</b> {t.group && <Tag variant="primary">まとめて実施</Tag>} <ScopeTag task={t} scope={scope} />
                        </td>
                        <td className={cn("whitespace-nowrap px-3.5 py-2.5 text-xs", !t.assignee && "text-amber-700")}>{owner(t.assignee) ?? "未割当"}</td>
                        <td className="px-3.5 py-2.5">
                          <ExecTag exec={t.exec} artistName={artistName} />
                        </td>
                        <td className="px-3.5 py-2.5 text-xs">{personName(t.approver, artistName)}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-xs">{t.start === t.due ? md(t.due) : `${md(t.start)}〜${md(t.due)}`}</td>
                        <td className="px-3.5 py-2.5">
                          <TaskStatusPill status={t.status} late={isLate(t, now)} due={md(t.due)} />
                        </td>
                        <td className={cn("px-3.5 py-2.5 text-right text-xs", info.missing ? "text-red-600" : "text-muted-foreground")}>{info.filled}/8</td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      <TaskSheet project={project} artistName={artistName} scope={scope} assignees={assignees} now={now} task={open} onOpen={openTask} />
    </>
  );
}

/** タスクの詳細を右に開くペイン（タスク画面・スケジュール画面で共通） */
export function TaskSheet({ project, artistName, scope = null, assignees, now, task, onOpen, modal = true }: { project: Project; artistName: string; scope?: Scope; assignees: Assignee[]; now: string; task: Task | null; onOpen: (id: string | null) => void; modal?: boolean }) {
  return (
    <Sheet open={!!task} onClose={() => onOpen(null)} modal={modal}>
      {task && <TaskDetail key={task.id} project={project} task={task} artistName={artistName} scope={scope} assignees={assignees} now={now} onOpen={onOpen} />}
    </Sheet>
  );
}

const FIELDS: { key: "trigger" | "doneWhen" | "affects" | "onChange"; label: string }[] = [
  { key: "trigger", label: "着手条件（何がそろったら始めるか）" },
  { key: "doneWhen", label: "完了条件（何ができたら終わりか）" },
  { key: "affects", label: "影響する仕事" },
  { key: "onChange", label: "変更があったときの対応" },
];

function TaskDetail({ project, task: t, artistName, scope, assignees, now, onOpen }: { project: Project; task: Task; artistName: string; scope: Scope; assignees: Assignee[]; now: string; onOpen: (id: string | null) => void }) {
  const sn = scopeNote(t, scope);
  const { run } = useAction();
  const info = taskInfo(t);
  const save = (patch: Partial<Pick<Task, "title" | "status" | "assignee" | "exec" | "approver" | "start" | "due" | "trigger" | "doneWhen" | "affects" | "onChange">>) =>
    run(() => client.projects.updateTask({ projectId: project.id, taskId: t.id, patch }), "保存しました");
  const people = Object.values(PEOPLE).filter((p) => p.kind !== "none");
  const approvers = Object.values(PEOPLE);
  const assigneeGone = !!t.assignee && !assignees.some((a) => a.id === t.assignee);
  const input = "w-full rounded-lg border bg-white px-2.5 py-1.5 text-sm outline-none focus:border-primary";
  const group = t.group ? project.tasks.filter((x) => x.group === t.group && x.id !== t.id) : [];
  // 日付の変更は、ドラッグと同じ判定を通す（共同承認後は記録し、固定の予定に影響するなら判断待ち）
  const moveDates = (start: string, due: string) =>
    run(
      () => client.projects.moveSchedule({ projectId: project.id, tasks: [{ id: t.id, start, due }], milestones: [] }),
      (r) => (r.result === "pending" ? "固定の予定に影響するため「判断待ち」に上げました（承認で反映）" : r.result === "recorded" ? "日程を変更し、変更として記録しました" : "日程を変更しました"),
    );
  const deps = (t.deps ?? []).map((id) => project.tasks.find((x) => x.id === id)).filter((x): x is Task => !!x);
  const deadline = t.milestone ? findMilestone(project, t.milestone) : null;

  return (
    <>
      <div className="border-b px-5 pb-3.5 pt-4">
        <div className="text-[11.5px] text-muted-foreground">
          {project.title} ・ {WS_NAME[t.ws]}
        </div>
        <div className="mb-2.5 mr-9 mt-1 text-lg font-bold leading-snug">{t.title}</div>
        <div className="inline-flex flex-wrap rounded-[9px] border bg-muted p-0.5">
          {TASK_STATUSES.map((s) => (
            <button key={s} onClick={() => save({ status: s })} className={cn("h-7 rounded-[7px] px-2.5 text-[12.5px] font-semibold", t.status === s ? "bg-card text-foreground shadow-sm" : "text-slate-500")}>
              {s}
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {isLate(t, now) && <Pill tone="late">遅れ</Pill>}
          {t.group && <Tag variant="primary">まとめて実施：{group.length + 1}件を同日に</Tag>}
          <ScopeTag task={t} scope={scope} long />
          <span className={cn("ml-auto text-[11.5px]", info.missing ? "text-red-600" : "text-muted-foreground")}>必要情報 {info.filled}/8</span>
        </div>
      </div>
      <div className="flex-1 space-y-0 overflow-auto px-5 pb-8 pt-1">
        <Row label="何をする">
          <input className={input} defaultValue={t.title} onBlur={(e) => e.target.value !== t.title && save({ title: e.target.value })} />
        </Row>
        <Row label="担当（ステータスを管理する従業員）" warn={t.assignee ? undefined : "未割当"}>
          <select
            className={cn(input, !t.assignee && "border-amber-300 bg-amber-50/40")}
            value={t.assignee ?? ""}
            onChange={(e) => save({ assignee: e.target.value || null })}
          >
            <option value="">未割当</option>
            {assigneeGone && <option value={t.assignee!}>（退出したメンバー）</option>}
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {assignees.length === 0 && <div className="mt-1 text-[11.5px] text-muted-foreground">割り当てられる従業員がいません。メンバー画面から招待してください。</div>}
        </Row>
        <div className="grid grid-cols-2 gap-2.5">
          <Row label="実行（誰が手を動かすか）">
            <select className={input} value={t.exec} onChange={(e) => save({ exec: e.target.value })}>
              {people.map((p) => (
                <option key={p.key} value={p.key}>
                  {isExternalExec(p.key) ? `外部：${personName(p.key)}` : personName(p.key, artistName)}
                </option>
              ))}
            </select>
          </Row>
          <Row label="誰が承認">
            <select className={input} value={t.approver} onChange={(e) => save({ approver: e.target.value })}>
              {approvers.map((p) => (
                <option key={p.key} value={p.key}>
                  {personName(p.key, artistName)}
                </option>
              ))}
            </select>
          </Row>
        </div>
        {sn && (
          <Note tone={sn.conflict ? "warn" : "default"} className="mb-2.5">
            {sn.conflict ? (
              <>
                <b>WSの担当外の業務です。</b>このアーティストの業務範囲では「{sn.item}」は原則担当しません。実行を本人か外部に変えるか、WSが行う場合は条件を本人と個別に決めてください。
              </>
            ) : sn.item ? (
              <>このアーティストの業務範囲では「{sn.item}」は個別協議です。WSが関わる範囲と条件を、本人と決めてから進めてください。</>
            ) : (
              <>WSの標準業務の外の作業です。WSが関わる範囲と条件を、本人と決めてから進めてください。</>
            )}
          </Note>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <Row label="開始">
            <input type="date" className={input} defaultValue={t.start} onBlur={(e) => e.target.value && e.target.value !== t.start && moveDates(e.target.value, e.target.value > t.due ? e.target.value : t.due)} />
          </Row>
          <Row label="期限">
            <input type="date" className={input} defaultValue={t.due} onBlur={(e) => e.target.value && e.target.value !== t.due && moveDates(t.start > e.target.value ? e.target.value : t.start, e.target.value)} />
          </Row>
        </div>
        <Row label="日程のつながり">
          <div className="space-y-1.5 text-[13px]">
            <div>
              <span className="text-muted-foreground">前のタスク：</span>
              {deps.length ? (
                deps.map((x, i) => (
                  <span key={x.id}>
                    {i > 0 && "、"}
                    <button onClick={() => onOpen(x.id)} className="text-primary hover:underline">
                      {x.title}
                    </button>
                  </span>
                ))
              ) : (
                <span className="text-muted-foreground">なし</span>
              )}
            </div>
            <div>
              <span className="text-muted-foreground">間に合わせる予定：</span>
              {deadline ? (
                <span className={cn(t.due > deadline.m.date && t.status !== "完了" && "font-semibold text-red-600")}>
                  {md(deadline.m.date)} {deadline.m.label}
                  {isFixedMilestone(deadline.m) && " 🔒"}
                </span>
              ) : (
                <span className="text-muted-foreground">なし</span>
              )}
            </div>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={!!t.fixed} onChange={(e) => run(() => client.projects.setFixed({ projectId: project.id, taskId: t.id, fixed: e.target.checked }), e.target.checked ? "固定にしました" : "固定を外しました")} />
              固定（本番・告知など、日程を動かさないタスク）
            </label>
          </div>
        </Row>
        {FIELDS.map((f) => (
          <Row key={f.key} label={f.label} warn={t[f.key] ? undefined : "未入力"}>
            <textarea
              rows={2}
              className={cn(input, "leading-relaxed", !t[f.key] && "border-red-200 bg-red-50/30")}
              defaultValue={t[f.key] ?? ""}
              onBlur={(e) => e.target.value !== (t[f.key] ?? "") && save({ [f.key]: e.target.value })}
            />
          </Row>
        ))}
        {group.length > 0 && (
          <Row label="同じ日にまとめて行うタスク">
            {group.map((x) => (
              <button key={x.id} onClick={() => onOpen(x.id)} className="block text-left text-[13px] text-primary hover:underline">
                {x.title}
              </button>
            ))}
          </Row>
        )}
        {t.note && (
          <Note tone="primary" className="mt-3">
            {t.note}
          </Note>
        )}
        {isExternalExec(t.exec) && (
          <Note className="mt-3">
            実行は外部（{personName(t.exec)}）です。外部の人はアプリに入らないので、担当の従業員が進み具合を確認してステータスを更新します。
          </Note>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ChangeButton project={project} taskTitle={t.title} label="このタスクの変更を記録" size="sm" />
          {!t.fixed && (
            <button
              onClick={() =>
                confirm(`「${t.title}」を削除しますか？${project.phase >= 3 ? "（変更として記録されます）" : ""}`) &&
                run(() => client.projects.removeTask({ projectId: project.id, taskId: t.id }), "タスクを削除しました").then((r) => r && onOpen(null))
              }
              className="ml-auto text-[12px] text-slate-400 hover:text-red-600"
            >
              このタスクを削除
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function Row({ label, warn, children }: { label: string; warn?: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-slate-100 py-2.5">
      <div className="mb-1.5 flex justify-between text-xs font-semibold text-slate-600">
        {label}
        {warn && <span className="text-red-600">{warn}</span>}
      </div>
      {children}
    </div>
  );
}

/** タスクを追加（共同承認のあとは「変更」に記録） */
function AddTaskButton({ project, artistName }: { project: Project; artistName: string }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  const field = "h-9 w-full rounded-lg border bg-white px-2.5 text-sm outline-none focus:border-primary";
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <button onClick={() => setOpen(true)} className="h-8 rounded-lg border bg-card px-3 text-[12.5px] font-semibold text-primary hover:border-primary">
        ＋ タスクを追加
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="タスクを追加" sub={project.phase >= 3 ? "共同承認のあとなので、追加は「変更」に記録されます" : project.title}>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(
                () =>
                  client.projects.addTask({
                    projectId: project.id,
                    ws: f.get("ws") as Task["ws"],
                    title: String(f.get("title")),
                    start: String(f.get("start")),
                    due: String(f.get("due")),
                    exec: String(f.get("exec")),
                    approver: String(f.get("approver")),
                  }),
                "タスクを追加しました",
              ).then((r) => r && setOpen(false));
            }}
          >
            <label className="text-xs font-semibold text-slate-600">
              何をする
              <input name="title" required className={cn(field, "mt-1")} placeholder="例：ラジオ出演の調整" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600">
                流れ
                <select name="ws" className={cn(field, "mt-1")}>
                  {WORKSTREAMS.map((w) => (
                    <option key={w.key} value={w.key}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <span />
              <label className="text-xs font-semibold text-slate-600">
                開始
                <input name="start" type="date" required defaultValue={today} className={cn(field, "mt-1")} />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                期限
                <input name="due" type="date" required defaultValue={today} className={cn(field, "mt-1")} />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                実行
                <select name="exec" defaultValue="ws" className={cn(field, "mt-1")}>
                  {Object.values(PEOPLE)
                    .filter((p) => p.kind !== "none")
                    .map((p) => (
                      <option key={p.key} value={p.key}>
                        {isExternalExec(p.key) ? `外部：${personName(p.key)}` : personName(p.key, artistName)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                誰が承認
                <select name="approver" defaultValue="ws" className={cn(field, "mt-1")}>
                  {Object.values(PEOPLE).map((p) => (
                    <option key={p.key} value={p.key}>
                      {personName(p.key, artistName)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg border px-3 text-sm">
                キャンセル
              </button>
              <button disabled={pending} className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">
                追加する
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
