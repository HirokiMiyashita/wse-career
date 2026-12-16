import Link from "next/link";
import { api } from "@/lib/orpc/server";
import { budgetSum, calcModel, diffDays, fmt, isLate, md, nextMilestone, planChecks, today, yen } from "@/lib/domain/calc";
import { currentAudience, topTracks } from "@/lib/domain/chartmetric";
import { LEVERS, WORKSTREAMS } from "@/lib/domain/constants";
import type { Lever, Task } from "@/lib/domain/types";
import { getProjectOr404 } from "@/server/queries";
import { Bar, Panel, Pill } from "@/components/app/ui";
import { NoPlan } from "@/components/project/no-plan";
import { GoalsButton } from "@/components/project/goals-dialog";
import { cn } from "@/lib/utils";

/** いま → この企画の目標 → キャリアのゴール を1本の線で表す */
function GoalTrack({ now, target, career, unit }: { now: number; target: number; career: number | null; unit: string }) {
  const max = Math.max(career ?? target, target, now) || 1;
  const X = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  return (
    <div className="relative mb-6 mt-8 h-2 rounded-full bg-slate-100">
      <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${X(now)}%` }} />
      <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-primary bg-white" style={{ left: `${X(target)}%` }} />
      {career !== null && <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-800" style={{ left: `${X(career)}%` }} />}
      <div className={cn("absolute -top-5 whitespace-nowrap text-[11px] font-semibold text-accent-foreground", X(target) > 85 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${X(target)}%` }}>
        この企画 {fmt(target)}
        {career === null ? unit : ""}
      </div>
      <div className="absolute left-0 top-3.5 whitespace-nowrap text-[11px] text-slate-500">いま {fmt(now)}</div>
      {career !== null && (
        <div className="absolute right-0 top-3.5 whitespace-nowrap text-[11px] text-slate-500">
          ゴール {fmt(career)}
          {unit}
        </div>
      )}
    </div>
  );
}

/** この目標のための施策とタスク（何をして目標に近づくか） */
function GoalLevers({ tasks, now, projectId }: { tasks: Task[]; now: string; projectId: string }) {
  if (!tasks.length) return <div className="mt-1 text-[11.5px] text-muted-foreground">この目標に結びついたタスクはまだありません</div>;
  const groups = [...new Set(tasks.map((t) => t.lever ?? "other"))].map((lv) => {
    const ts = tasks.filter((t) => (t.lever ?? "other") === lv);
    return { lv, name: lv === "other" ? "そのほか" : LEVERS[lv as Lever], ts, done: ts.filter((t) => t.status === "完了").length, late: ts.filter((t) => isLate(t, now)).length };
  });
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11.5px]">
      <span className="text-muted-foreground">この目標のための施策：</span>
      {groups.map((g) => (
        <Link key={g.lv} href={`/dashboard/projects/${projectId}/tasks?task=${g.ts.find((t) => t.status !== "完了")?.id ?? g.ts[0].id}`} className={cn("rounded-md border px-1.5 py-0.5 hover:border-primary", g.late ? "border-red-200 text-red-700" : "text-slate-600")} title={g.ts.map((t) => `${t.title}（${t.status}）`).join("\n")}>
          {g.name} {g.done}/{g.ts.length}
          {g.late ? `・遅れ${g.late}` : ""}
        </Link>
      ))}
    </div>
  );
}

export default async function ProjectOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ project: p, artist }, approvals, bm, songs] = await Promise.all([getProjectOr404(id), api.approvals.list(), api.library.benchmarks(), api.library.songs({ projectId: id })]);
  const { listeners } = await api.artists.trends({ artistId: artist.id });
  const now = today();
  const c = calcModel(p, bm);
  const n = nextMilestone(p, now);
  const apv = approvals.filter((a) => a.projectId === p.id && !(a.ws && a.artist));
  const checks = planChecks(p, now, bm, currentAudience(artist.plan, listeners.month, listeners.last));
  // 収録候補の楽曲：権利の確認が残っている曲（楽曲タブ）
  const unchecked = songs.filter((s) => s.rights.includes("ng"));
  if (songs.length) checks.push(unchecked.length ? { level: "wa", text: `権利の確認が残っている収録候補が${unchecked.length}曲（${unchecked.slice(0, 3).map((s) => s.title).join("、")}${unchecked.length > 3 ? " ほか" : ""}）` } : { level: "ok", text: `収録候補${songs.length}曲の権利はすべて確認済み` });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-4">
        <Panel title="この企画の目標" hint="キャリアのゴールに対して、どこまで進めるか" action={<GoalsButton project={p} pillars={artist.plan.pillars.map((x) => ({ id: x.id, name: x.name }))} topTrack={topTracks(artist.plan.chartmetric?.tracks)[0]} />}>
          <div className="px-5 pb-4">
            {p.goals.map((g) => {
              const pillar = g.pillar ? artist.plan.pillars.find((x) => x.id === g.pillar) : null;
              const ck = pillar?.kpis.find((k) => k.label === g.label || (/動員/.test(g.label) && /動員/.test(k.label)));
              return (
                <div key={g.id} className="border-b border-slate-100 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2.5">
                    <b>{g.label}</b>
                    <span className="text-[11.5px] text-muted-foreground">
                      {pillar ? `柱：${pillar.name} ・ ` : ""}期限 {g.due.replace(/-/g, "/")}
                    </span>
                  </div>
                  {g.unit === "円以上" ? (
                    <>
                      <div className="mt-1.5 text-[13px]">
                        目標：ライブ単体で赤字にしない（見込 <b className={c.liveNet < 0 ? "text-red-600" : "text-emerald-600"}>{yen(c.liveNet)}</b>）
                      </div>
                      <div className="text-[11.5px] text-muted-foreground">お金は目的ではなく、活動を続けられるかの確認として見ます</div>
                    </>
                  ) : (
                    <GoalTrack now={g.now ?? 0} target={g.target} career={ck ? ck.target : null} unit={g.unit} />
                  )}
                  <GoalLevers tasks={p.tasks.filter((t) => t.goals.includes(g.id))} now={now} projectId={p.id} />
                </div>
              );
            })}
            <div className="pt-3 text-[12.5px] text-slate-500">何のために：{p.purpose.join("／")}</div>
          </div>
        </Panel>
        {p.tasks.length ? (
          <Panel title="流れごとの進み具合" action={<Link href={`/dashboard/projects/${p.id}/tasks`} className="text-xs text-primary">タスクを見る</Link>}>
            <div className="px-5 py-2">
              {WORKSTREAMS.map((w) => {
                const ts = p.tasks.filter((t) => t.ws === w.key);
                if (!ts.length) return null;
                const done = ts.filter((t) => t.status === "完了").length;
                const late = ts.filter((t) => isLate(t, now)).length;
                return (
                  <div key={w.key} className="grid grid-cols-[80px_1fr_96px] items-center gap-3 py-2">
                    <b className="text-[13px]">{w.name}</b>
                    <Bar value={(done / ts.length) * 100} tone={late ? "ng" : done === ts.length ? "ok" : "primary"} />
                    <span className={cn("text-[11.5px]", late ? "text-red-600" : "text-muted-foreground")}>
                      {done}/{ts.length} 完了{late ? `・遅れ${late}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </Panel>
        ) : (
          <NoPlan projectId={p.id} />
        )}
      </div>
      <div className="grid content-start gap-4">
        <section className="rounded-xl border bg-card p-5 shadow-xs">
          <div className="text-xs font-semibold text-muted-foreground">次の予定</div>
          {n ? (
            <div className="mt-1.5 flex items-center gap-3">
              <div className="w-14 text-center">
                <b className="block text-2xl leading-tight">{md(n.date)}</b>
                <span className="text-[11px] text-muted-foreground">あと{diffDays(now, n.date)}日</span>
              </div>
              <b>{n.label}</b>
            </div>
          ) : (
            <div className="mt-1.5 text-sm text-muted-foreground">未設定</div>
          )}
        </section>
        {apv.length > 0 && (
          <Panel title="判断が必要なこと">
            {apv.map((a) => (
              <Link key={a.id} href="/dashboard/approvals" className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-b-0 hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold leading-snug">{a.title}</div>
                  <div className="text-[11.5px] text-muted-foreground">{a.reason}</div>
                </div>
                <Pill tone={a.due < now ? "late" : "wait"}>{md(a.due)}</Pill>
              </Link>
            ))}
          </Panel>
        )}
        <Panel title="計画チェック">
          <div className="px-5 pb-2 pt-1">
            {checks.length === 0 && <div className="py-3 text-[13px] text-muted-foreground">計画ができると表示されます</div>}
            {checks.map((x) => (
              <div key={x.text} className="flex gap-2.5 border-b border-slate-100 py-2.5 text-[13px] last:border-b-0">
                <span className={cn("mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white", { ok: "bg-emerald-600", wa: "bg-amber-500", ng: "bg-red-600" }[x.level])}>
                  {x.level === "ok" ? "✓" : "!"}
                </span>
                {x.text}
              </div>
            ))}
          </div>
        </Panel>
        {p.budget.length > 0 && (
          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <b>続けられるか（お金）</b>
            <div className="mb-2 mt-0.5 text-[11.5px] text-muted-foreground">活動を続けるための確認。目標そのものではありません</div>
            {(
              [
                [p.phase >= 3 ? "承認済み予算" : "予算（案）", yen(c.total), ""],
                ["発注済み・見込", yen(budgetSum(p, "committed")), ""],
                ["支払済み", yen(budgetSum(p, "paid")), ""],
              ] as const
            ).map(([k, v, cls]) => (
              <div key={k} className="flex justify-between border-b border-slate-100 py-1.5 text-[13px]">
                <span>{k}</span>
                <span className={cls}>{v}</span>
              </div>
            ))}
            {p.model.capacity > 0 && (
              <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] leading-relaxed text-slate-600">
                <div className="mb-1 font-semibold text-slate-700">ライブ単体の見込み（前提から計算）</div>
                <div>
                  想定動員：月間リスナー {fmt(p.model.listeners)}人 × 転換率 {p.model.conv}% ＝ <b>{fmt(c.attendance)}人</b>（キャパ {fmt(p.model.capacity)}人）
                </div>
                <div>
                  チケット {yen(c.ticket)}（{fmt(c.attendance)}人 × {yen(p.model.price)}）＋ 物販 {yen(c.merch)}（購買率 {p.model.merchRate}% × {yen(p.model.merchSpend)}）
                </div>
                <div>− ライブ・グッズの費用 {yen(c.liveCost)}</div>
                <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 text-[13px]">
                  <span>見込み</span>
                  <b className={c.liveNet < 0 ? "text-red-600" : "text-emerald-600"}>{yen(c.liveNet)}</b>
                </div>
              </div>
            )}
          </section>
        )}
        <div className="text-xs text-muted-foreground">作成元：{p.planSource ?? "—"}</div>
      </div>
    </div>
  );
}
