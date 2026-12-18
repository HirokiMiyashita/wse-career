"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { client } from "@/lib/orpc/client";
import { yen } from "@/lib/domain/calc";
import { LEVERS, PEOPLE, WORKSTREAMS, personName } from "@/lib/domain/constants";
import { buildOptions, generatePlan, type OptionKey } from "@/lib/domain/plan-generator";
import { ANCHORS, BUDGET_PER, CONDITIONS, LANE_PALETTE, MILESTONE_REFS, type Anchor, type LaneColors, type PlanTemplate, type TemplateBudget, type TemplateTask } from "@/lib/domain/template";
import type { Artist, Lever, Project, WorkstreamKey } from "@/lib/domain/types";
import { Note } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Gantt } from "@/components/project/gantt";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 例の計画を作るときの企画の種類 */
const SAMPLES: { label: string; types: string[] }[] = [
  { label: "EP＋ワンマン", types: ["EP", "ワンマン"] },
  { label: "アルバム＋ワンマン", types: ["アルバム", "ワンマン"] },
  { label: "シングル＋ワンマン", types: ["シングル", "ワンマン"] },
  { label: "アルバムだけ", types: ["アルバム"] },
  { label: "EPだけ", types: ["EP"] },
  { label: "シングルだけ", types: ["シングル"] },
  { label: "ワンマンだけ", types: ["ワンマン"] },
];
const SAMPLE_ARTIST = { id: "sample", name: "例", role: "", color: "#4338ca", plan: { horizon: "", years: 2, vision: "", pillars: [], steps: [{ label: "例", text: "", focus: [] }], ideas: [], nextReview: "", reviews: [], status: "確定", scope: null } } as unknown as Artist;
function sampleProject(types: string[]): Project {
  return {
    id: "sample",
    artistId: "sample",
    title: "例の計画",
    types,
    linked: "",
    phase: 1,
    period: "",
    purpose: [],
    goals: [
      { id: "G1", label: "月間リスナー", now: 5000, target: 10000, unit: "人", due: "", basis: "", pillar: "fan" },
      { id: "G2", label: "ワンマン動員", now: 0, target: 200, unit: "人", due: "", basis: "", pillar: "live" },
      { id: "G3", label: "ライブ単体の収支", now: null, target: 0, unit: "円以上", due: "", basis: "", pillar: "base" },
    ],
    model: { listeners: 10000, conv: 1, capacity: 200, price: 3500, merchRate: 30, merchSpend: 3000, plays: 0, perPlay: 0.4 },
    milestones: [],
    tasks: [],
    budget: [],
    changes: [],
    planSource: null,
    step: 0,
    pillars: [],
    why: "",
  };
}

const input = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary disabled:bg-slate-50";
const area = "w-full rounded-md border bg-white px-2 py-1 text-[12.5px] outline-none focus:border-primary disabled:bg-slate-50";
const PEOPLE_LIST = Object.values(PEOPLE);

/** 計画テンプレートの編集（管理者）。タスクと予算の雛形を表で編集し、例の計画と検証結果をその場で見る */
export function TemplateEditor({ template, canEdit, now }: { template: PlanTemplate; canEdit: boolean; now: string }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [tasks, setTasks] = useState<TemplateTask[]>(template.tasks);
  const [budget, setBudget] = useState<TemplateBudget[]>(template.budget);
  const [colors, setColors] = useState<LaneColors>(template.colors ?? {});
  const [open, setOpen] = useState<string | null>(null);
  const [sample, setSample] = useState(0);
  const [option, setOption] = useState<OptionKey>("A");
  const [dirty, setDirty] = useState(false);
  const seq = useRef(0);
  const newKey = (prefix: string) => `${prefix}${tasks.length + budget.length}-${++seq.current}`;
  const builtIn = template.id === "standard";

  const updTask = (key: string, patch: Partial<TemplateTask>) => {
    setTasks((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));
    setDirty(true);
  };
  const updBudget = (key: string, patch: Partial<TemplateBudget>) => {
    setBudget((bs) => bs.map((b) => (b.key === key ? { ...b, ...patch } : b)));
    setDirty(true);
  };
  function addTask(ws: WorkstreamKey) {
    const key = newKey("t");
    setTasks((ts) => [...ts, { key, ws, title: "新しいタスク", when: "always", start: { anchor: "start", offset: 0 }, due: { anchor: "start", offset: 7 }, exec: "ws", approver: "ws", trigger: "", doneWhen: "", affects: "", onChange: "", deps: [] }]);
    setOpen(key);
    setDirty(true);
  }
  function removeTask(key: string) {
    setTasks((ts) => ts.filter((t) => t.key !== key).map((t) => ({ ...t, deps: t.deps.filter((d) => d !== key) })));
    setDirty(true);
  }

  // 例の計画と検証（全パターンも確認）
  const preview = useMemo(() => {
    const body = { tasks, budget };
    const p = sampleProject(SAMPLES[sample].types);
    const o = buildOptions(p, SAMPLE_ARTIST, now).find((x) => x.key === option)!;
    const g = generatePlan(o, p, now, body);
    const all = SAMPLES.flatMap((s) =>
      (["A", "B", "C"] as const).flatMap((k) => {
        const sp = sampleProject(s.types);
        const so = buildOptions(sp, SAMPLE_ARTIST, now).find((x) => x.key === k)!;
        return generatePlan(so, sp, now, body).issues.map((x) => `${s.label}・案${k}：${x}`);
      }),
    );
    return { project: { ...p, tasks: g.tasks, milestones: g.milestones, budget: g.budget }, issues: g.issues, all: [...new Set(all)], total: g.budget.reduce((s, b) => s + (b.plan ?? 0), 0), title: o.title };
  }, [tasks, budget, sample, option, now]);

  function save() {
    run(() => client.templates.save({ id: builtIn ? undefined : template.id, name, description, tasks, budget, colors }), "テンプレートを保存しました").then((r) => {
      if (!r) return;
      setDirty(false);
      if (builtIn) router.push(`/dashboard/templates/${r.id}`);
    });
  }

  const taskLabel = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const anchorSelect = (value: { anchor: Anchor; offset: number }, onChange: (v: { anchor: Anchor; offset: number }) => void) => (
    <span className="inline-flex items-center gap-1">
      <select className={cn(input, "w-[118px]")} disabled={!canEdit} value={value.anchor} onChange={(e) => onChange({ ...value, anchor: e.target.value as Anchor })}>
        {ANCHORS.map((a) => (
          <option key={a.key} value={a.key} title={a.hint}>
            {a.label}
          </option>
        ))}
      </select>
      <input type="number" className={cn(input, "w-16 text-right")} disabled={!canEdit} value={value.offset} onChange={(e) => onChange({ ...value, offset: Number(e.target.value) || 0 })} />
      <span className="text-[11px] text-muted-foreground">日</span>
    </span>
  );

  return (
    <div className="space-y-4">
      {/* 基本情報 */}
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
          <label className="text-xs font-semibold text-slate-600">
            名前
            <input className={cn(input, "mt-1 w-full text-sm")} disabled={!canEdit} value={name} onChange={(e) => (setName(e.target.value), setDirty(true))} />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            説明（計画を作るときに表示）
            <input className={cn(input, "mt-1 w-full text-sm")} disabled={!canEdit} value={description} onChange={(e) => (setDescription(e.target.value), setDirty(true))} />
          </label>
          {canEdit && (
            <Button disabled={pending || !dirty} onClick={save}>
              {builtIn ? "テンプレートとして保存" : dirty ? "保存する" : "保存済み"}
            </Button>
          )}
        </div>
        {!canEdit && <Note className="mt-3">テンプレートを編集できるのは管理者だけです。</Note>}
        <div className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
          タスク名・項目名で使える差し込み：{"{n}"}＝先行曲の番号（①②③） {"{release}"}＝作品（アルバム・EP・シングル） {"{show}"}＝公演名 {"{capacity}"}＝キャパ {"{songs}"}＝曲数 {"{mv}"}＝MVが2本のとき「（2本）」。開始・期限は「基準の日から何日後（マイナスは前）」です。
        </div>
      </section>

      {/* 行の色 */}
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <b>行の色</b>
        <span className="ml-2 text-[12px] text-muted-foreground">ガントチャートの行（企画・音源など）の棒の色です。このテンプレートから作った企画に使われます（テンプレートを使っていない企画は既定のテンプレートの色）。遅れは赤い枠で出るので、赤に近い色は避けると見分けやすくなります</span>
        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 md:grid-cols-2">
          {WORKSTREAMS.map((w) => (
            <div key={w.key} className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="w-20 shrink-0 text-[13px] font-semibold">{w.name}</span>
              <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={`${w.name}の色`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!colors[w.key]}
                  aria-label="色なし"
                  title="色なし"
                  disabled={!canEdit}
                  onClick={() => {
                    const next = { ...colors };
                    delete next[w.key];
                    setColors(next);
                    setDirty(true);
                  }}
                  className={cn("size-6 rounded-full border bg-slate-100 text-[10px] text-slate-400", !colors[w.key] && "ring-2 ring-slate-800 ring-offset-1")}
                >
                  ✕
                </button>
                {LANE_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={colors[w.key] === c}
                    aria-label={c}
                    title={c}
                    disabled={!canEdit}
                    onClick={() => (setColors({ ...colors, [w.key]: c }), setDirty(true))}
                    className={cn("size-6 rounded-full border border-white", colors[w.key] === c && "ring-2 ring-slate-800 ring-offset-1")}
                    style={{ background: c }}
                  />
                ))}
                <label className={cn("relative size-6 cursor-pointer overflow-hidden rounded-full border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]", colors[w.key] && !LANE_PALETTE.includes(colors[w.key]!) && "ring-2 ring-slate-800 ring-offset-1", !canEdit && "pointer-events-none opacity-50")} title="ほかの色">
                  <input type="color" className="absolute inset-0 cursor-pointer opacity-0" disabled={!canEdit} value={colors[w.key] ?? "#6366f1"} onChange={(e) => (setColors({ ...colors, [w.key]: e.target.value }), setDirty(true))} aria-label={`${w.name}のほかの色`} />
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 例の計画と検証 */}
      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <b>例の計画</b>
          <select className={input} value={sample} onChange={(e) => setSample(Number(e.target.value))}>
            {SAMPLES.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
          <select className={input} value={option} onChange={(e) => setOption(e.target.value as OptionKey)}>
            {(["A", "B", "C"] as const).map((k) => (
              <option key={k} value={k}>
                案{k}
              </option>
            ))}
          </select>
          <span className="text-[12px] text-muted-foreground">
            {preview.title} ・ タスク {preview.project.tasks.length} ・ 予算 {yen(preview.total)}
          </span>
        </div>
        <div className={cn("mt-3 rounded-lg px-3 py-2 text-[12.5px]", preview.all.length ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>
          {preview.all.length ? (
            <>
              <b>確認が必要な点（全{SAMPLES.length * 3}パターン中）</b>
              <ul className="mt-1 max-h-32 overflow-auto">
                {preview.all.map((x) => (
                  <li key={x}>・{x}</li>
                ))}
              </ul>
            </>
          ) : (
            <>全{SAMPLES.length * 3}パターン（企画の種類×案A/B/C）で、期限が開始より前のタスク・予定に間に合わないタスクはありません</>
          )}
        </div>
        <div className="mt-3">{preview.project.tasks.length ? <Gantt project={preview.project} now={now} colors={colors} /> : <div className="text-sm text-muted-foreground">この種類ではタスクが作られません</div>}</div>
      </section>

      {/* タスクの雛形 */}
      <section className="rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <b>タスクの雛形</b>
          <span className="ml-2 text-[12px] text-muted-foreground">行をクリックすると、着手条件・完了条件などの詳細を編集できます</span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] text-[12.5px]">
            <thead>
              <tr className="bg-slate-50 text-left text-[11.5px] text-muted-foreground">
                {["タスク名", "作る条件", "開始", "期限", "実行", "承認", "前のタスク", "間に合わせる予定", "固定", ""].map((h) => (
                  <th key={h} className="whitespace-nowrap border-b px-2.5 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {WORKSTREAMS.map((w) => {
                const rows = tasks.filter((t) => t.ws === w.key);
                return [
                  <tr key={w.key} className="bg-slate-50/70">
                    <td colSpan={10} className="px-2.5 py-1.5 text-[12px] font-bold text-slate-600">
                      {w.name}
                      {canEdit && (
                        <button onClick={() => addTask(w.key)} className="ml-3 text-[11.5px] font-semibold text-primary">
                          ＋ タスクを追加
                        </button>
                      )}
                    </td>
                  </tr>,
                  ...rows.flatMap((t) => {
                    const row = (
                      <tr key={t.key} className={cn("border-b border-slate-100 align-middle", open === t.key && "bg-indigo-50/40")} onClick={(e) => (e.target as HTMLElement).tagName === "TD" && setOpen(open === t.key ? null : t.key)}>
                        <td className="px-2.5 py-1.5">
                          <input className={cn(input, "w-60")} disabled={!canEdit} value={t.title} onChange={(e) => updTask(t.key, { title: e.target.value })} />
                        </td>
                        <td className="px-2.5 py-1.5">
                          <select className={cn(input, "w-36")} disabled={!canEdit} value={t.when} onChange={(e) => updTask(t.key, { when: e.target.value as TemplateTask["when"] })}>
                            {CONDITIONS.map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">{anchorSelect(t.start, (v) => updTask(t.key, { start: v }))}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">{anchorSelect(t.due, (v) => updTask(t.key, { due: v }))}</td>
                        <td className="px-2.5 py-1.5">
                          <select className={cn(input, "w-28")} disabled={!canEdit} value={t.exec} onChange={(e) => updTask(t.key, { exec: e.target.value })}>
                            {PEOPLE_LIST.filter((x) => x.kind !== "none").map((x) => (
                              <option key={x.key} value={x.key}>
                                {personName(x.key)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <select className={cn(input, "w-24")} disabled={!canEdit} value={t.approver} onChange={(e) => updTask(t.key, { approver: e.target.value })}>
                            {PEOPLE_LIST.map((x) => (
                              <option key={x.key} value={x.key}>
                                {personName(x.key)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <div className="flex max-w-56 flex-wrap items-center gap-1">
                            {t.deps.map((d) => (
                              <span key={d} className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11.5px]">
                                {taskLabel(d)}
                                {canEdit && (
                                  <button onClick={() => updTask(t.key, { deps: t.deps.filter((x) => x !== d) })} className="text-slate-400 hover:text-red-600" aria-label="外す">
                                    ×
                                  </button>
                                )}
                              </span>
                            ))}
                            {canEdit && (
                              <select className={cn(input, "h-6 w-16 px-1 text-[11px]")} value="" onChange={(e) => e.target.value && updTask(t.key, { deps: [...t.deps, e.target.value] })}>
                                <option value="">＋</option>
                                {tasks
                                  .filter((x) => x.key !== t.key && !t.deps.includes(x.key))
                                  .map((x) => (
                                    <option key={x.key} value={x.key}>
                                      {x.title}
                                    </option>
                                  ))}
                              </select>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <select className={cn(input, "w-36")} disabled={!canEdit} value={t.milestone ?? ""} onChange={(e) => updTask(t.key, { milestone: (e.target.value || undefined) as TemplateTask["milestone"] })}>
                            <option value="">なし</option>
                            {MILESTONE_REFS.map((m) => (
                              <option key={m.key} value={m.key}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2.5 py-1.5 text-center">
                          <input type="checkbox" disabled={!canEdit} checked={!!t.fixed} onChange={(e) => updTask(t.key, { fixed: e.target.checked })} />
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right">
                          <button onClick={() => setOpen(open === t.key ? null : t.key)} className="text-[11.5px] text-primary">
                            {open === t.key ? "閉じる" : "詳細"}
                          </button>
                          {canEdit && (
                            <button onClick={() => confirm(`「${t.title}」を削除しますか？`) && removeTask(t.key)} className="ml-2 text-[11.5px] text-slate-400 hover:text-red-600">
                              削除
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                    if (open !== t.key) return [row];
                    return [
                      row,
                      <tr key={`${t.key}-detail`} className="border-b border-slate-100 bg-indigo-50/40">
                        <td colSpan={10} className="px-2.5 pb-3 pt-1">
                          <div className="grid gap-2 md:grid-cols-4">
                            {(
                              [
                                ["trigger", "着手条件"],
                                ["doneWhen", "完了条件"],
                                ["affects", "影響する仕事"],
                                ["onChange", "変更があったときの対応"],
                              ] as const
                            ).map(([k, label]) => (
                              <label key={k} className="text-[11.5px] font-semibold text-slate-600">
                                {label}
                                <textarea rows={2} className={cn(area, "mt-1")} disabled={!canEdit} value={t[k]} onChange={(e) => updTask(t.key, { [k]: e.target.value })} />
                              </label>
                            ))}
                          </div>
                          <div className="mt-2 grid gap-2 md:grid-cols-4">
                            <label className="text-[11.5px] font-semibold text-slate-600 md:col-span-2">
                              メモ（タスクの詳細に表示）
                              <input className={cn(input, "mt-1 w-full")} disabled={!canEdit} value={t.note ?? ""} onChange={(e) => updTask(t.key, { note: e.target.value || undefined })} />
                            </label>
                            <label className="text-[11.5px] font-semibold text-slate-600">
                              施策（ゴールへの効き方）
                              <select className={cn(input, "mt-1 w-full")} disabled={!canEdit} value={t.lever ?? ""} onChange={(e) => updTask(t.key, { lever: (e.target.value || null) as Lever | null })}>
                                <option value="">なし</option>
                                {Object.entries(LEVERS).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="text-[11.5px] font-semibold text-slate-600">
                              進める目標
                              <select className={cn(input, "mt-1 w-full")} disabled={!canEdit} value={t.goal ?? ""} onChange={(e) => updTask(t.key, { goal: (e.target.value || undefined) as TemplateTask["goal"] })}>
                                <option value="">なし</option>
                                <option value="listeners">リスナー</option>
                                <option value="live">ライブ動員</option>
                                <option value="money">収支</option>
                              </select>
                            </label>
                            <label className="text-[11.5px] font-semibold text-slate-600">
                              まとめて実施のグループ名
                              <input className={cn(input, "mt-1 w-full")} disabled={!canEdit} value={t.group ?? ""} placeholder="例：SHOOT" onChange={(e) => updTask(t.key, { group: e.target.value || undefined })} />
                            </label>
                            <label className="flex items-center gap-2 pt-5 text-[12px] text-slate-600">
                              <input type="checkbox" disabled={!canEdit} checked={t.scope === "個別協議"} onChange={(e) => updTask(t.key, { scope: e.target.checked ? "個別協議" : undefined })} />
                              WSの標準業務外（個別協議）
                            </label>
                          </div>
                        </td>
                      </tr>,
                    ];
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 予算の雛形 */}
      <section className="rounded-xl border bg-card shadow-xs">
        <header className="flex items-center border-b px-5 py-3.5">
          <b>予算の雛形</b>
          {canEdit && (
            <button
              onClick={() => {
                setBudget((bs) => [...bs, { key: newKey("b"), category: "その他", item: "新しい項目", when: "always", amount: 0, per: "fixed" }]);
                setDirty(true);
              }}
              className="ml-3 text-[12px] font-semibold text-primary"
            >
              ＋ 項目を追加
            </button>
          )}
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[12.5px]">
            <thead>
              <tr className="bg-slate-50 text-left text-[11.5px] text-muted-foreground">
                {["費目", "項目", "作る条件", "金額（円）", "単位", ""].map((h) => (
                  <th key={h} className="border-b px-2.5 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {budget.map((b) => (
                <tr key={b.key} className="border-b border-slate-100">
                  <td className="px-2.5 py-1.5">
                    <input className={cn(input, "w-28")} disabled={!canEdit} value={b.category} onChange={(e) => updBudget(b.key, { category: e.target.value })} />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input className={cn(input, "w-56")} disabled={!canEdit} value={b.item} onChange={(e) => updBudget(b.key, { item: e.target.value })} />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <select className={cn(input, "w-40")} disabled={!canEdit} value={b.when} onChange={(e) => updBudget(b.key, { when: e.target.value as TemplateBudget["when"] })}>
                      {CONDITIONS.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="number"
                      className={cn(input, "w-32 text-right")}
                      disabled={!canEdit}
                      value={b.amount ?? ""}
                      placeholder="条件未確定"
                      onChange={(e) => updBudget(b.key, { amount: e.target.value === "" ? null : Number(e.target.value) })}
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <select className={cn(input, "w-32")} disabled={!canEdit} value={b.per} onChange={(e) => updBudget(b.key, { per: e.target.value as TemplateBudget["per"] })}>
                      {BUDGET_PER.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2.5 py-1.5 text-right">
                    {canEdit && (
                      <button
                        onClick={() => {
                          setBudget((bs) => bs.filter((x) => x.key !== b.key));
                          setDirty(true);
                        }}
                        className="text-[11.5px] text-slate-400 hover:text-red-600"
                      >
                        削除
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-2.5 text-[11.5px] text-muted-foreground">金額を空にすると「条件未確定」（金額を入れない費目）になります。</div>
      </section>
    </div>
  );
}
