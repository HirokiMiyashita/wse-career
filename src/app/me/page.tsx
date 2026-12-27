import Link from "next/link";
import { api } from "@/lib/orpc/server";
import { budgetSum, currentStep, diffDays, openMilestones, formatKpi, formatNow, kpiProgress, md, nextMilestone, pillarProgress, progress, today, weekday, yen, ymd } from "@/lib/domain/calc";
import { PHASES } from "@/lib/domain/constants";
import { NEXT_PLAN_REF } from "@/lib/domain/plan-period";
import { PastPlans, ReviewLists } from "@/components/artist/plan-results";
import type { Approval, NextPlan, Project } from "@/lib/domain/types";
import { stepGoalLines } from "@/lib/domain/step-goals";
import { Bar, Pill } from "@/components/app/ui";
import { ApproveButton } from "@/components/me/approve-button";
import { getCurrentMember } from "@/server/members";

const KIND_LABEL: Record<Approval["kind"], string> = { plan: "キャリアプラン", project: "企画の共同承認", change: "企画の変更", task: "タスク", deal: "案件" };

function Section({ title, sub, children, id }: { title: string; sub?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="mt-6 scroll-mt-16">
      <h2 className="mb-2.5 flex items-baseline gap-2 px-1 text-[15px] font-bold">
        {title}
        {sub && <small className="text-[11.5px] font-normal text-muted-foreground">{sub}</small>}
      </h2>
      {children}
    </section>
  );
}

/** 判断待ちの中身（何に承認するのか） */
function ApprovalDetail({ a, project, next }: { a: Approval; project: Project | undefined; next: NextPlan | undefined }) {
  if (a.kind === "plan" && a.ref === NEXT_PLAN_REF)
    return next ? (
      <div className="space-y-3 text-[13px] leading-relaxed text-slate-600">
        <p>いまのプランを締めくくり、{next.horizon}までの次のプランに切り替えます。WSと両方の承認がそろうまでは、いまのプランのままです。</p>
        <div>
          <b className="text-[12px] text-foreground">{next.horizon}に目指す姿</b>
          <div className="mt-0.5 font-semibold text-foreground">{next.vision}</div>
        </div>
        <div>
          <b className="text-[12px] text-foreground">目標</b>
          {next.pillars.map((p) => (
            <div key={p.id}>
              ・{p.name}：{p.goal}
              {p.kpis.map((k) => (
                <div key={k.label} className="pl-4 text-[12.5px]">
                  {k.label} {formatNow(k)} → <b>{formatKpi(k.target, k.unit)}</b>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div>
          <b className="text-[12px] text-foreground">ステップ</b>
          {next.steps.map((s) => (
            <div key={s.label}>
              ・{s.label}：{s.text}
            </div>
          ))}
        </div>
        <details>
          <summary className="cursor-pointer text-[12px] font-semibold text-primary">いまのプランの振り返りを見る</summary>
          <div className="mt-2">
            <ReviewLists review={next.review} />
          </div>
        </details>
      </div>
    ) : null;
  if (a.kind === "plan")
    return (
      <p className="text-[13px] leading-relaxed text-slate-600">
        目指す姿・4つの柱・ステップの内容に合意します。内容は<a href="#plan" className="text-primary underline">このページの下</a>で確認できます。
      </p>
    );
  if (a.kind === "project" && project)
    return (
      <div className="space-y-2 text-[13px] text-slate-600">
        <p>企画の目的・日程・予算・役割を確定します。</p>
        <dl className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 rounded-xl bg-slate-50 p-3 text-[12.5px]">
          <dt className="text-muted-foreground">期間</dt>
          <dd>{project.period}</dd>
          <dt className="text-muted-foreground">主な予定</dt>
          <dd>
            {project.milestones.slice(0, 5).map((m) => (
              <div key={m.date + m.label}>
                {md(m.date)} {m.label}
              </div>
            ))}
          </dd>
          <dt className="text-muted-foreground">予算</dt>
          <dd>{yen(budgetSum(project, "plan"))}</dd>
        </dl>
        <Link href={`/me/projects/${project.id}`} className="inline-block text-primary underline">
          企画の詳細を見る
        </Link>
      </div>
    );
  const change = a.kind === "change" ? project?.changes.find((c) => c.id === a.ref) : undefined;
  if (change?.type === "日程")
    return (
      <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-[12.5px] text-slate-600">
        {change.memo.split("／").map((l) => (
          <div key={l}>{l.startsWith("重要：") ? <span className="text-amber-700">{l.replace("重要：", "理由：")}</span> : `・${l}`}</div>
        ))}
        <div className="text-[11.5px] text-muted-foreground">承認がそろうと、この日程に変わります。</div>
      </div>
    );
  if (change)
    return (
      <dl className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 rounded-xl bg-slate-50 p-3 text-[12.5px] text-slate-600">
        <dt className="text-muted-foreground">影響</dt>
        <dd>{change.areas.join("・") || "—"}</dd>
        <dt className="text-muted-foreground">費用</dt>
        <dd>{change.cost ? `+${yen(change.cost)}` : "変わらない"}</dd>
        <dt className="text-muted-foreground">日程</dt>
        <dd>{change.days ? `${change.days}日 後ろにずれる` : "変わらない"}</dd>
      </dl>
    );
  return <p className="text-[13px] text-slate-600">{a.reason}</p>;
}

export default async function MePage() {
  const [member, artists, projects, approvals] = await Promise.all([getCurrentMember(), api.artists.list(), api.projects.list(), api.approvals.list()]);
  const artist = artists.find((a) => a.id === member?.artist_id)!;
  const pl = artist.plan;
  const now = today();
  const mine = projects.filter((p) => p.artistId === artist.id);
  const toApprove = approvals.filter((a) => a.artistId === artist.id && !a.artist).sort((a, b) => a.due.localeCompare(b.due));
  const waitingWs = approvals.filter((a) => a.artistId === artist.id && a.artist && !a.ws);
  const active = mine.filter((p) => p.phase < 5);
  const done = mine.filter((p) => p.phase >= 5);
  const upcoming = active
    .flatMap((p) => openMilestones(p).map((m) => ({ ...m, project: p })))
    .filter((m) => m.date >= now)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6);
  const cur = currentStep(pl.steps, now);
  const step = pl.steps[cur];

  return (
    <>
      {/* ゴール */}
      <section className="rounded-2xl bg-linear-to-br from-indigo-600 to-indigo-800 p-5 text-white shadow-md">
        {pl.purpose && (
          <div className="mb-4 border-b border-white/15 pb-4">
            <div className="text-[12px] font-semibold text-indigo-200">何のために音楽をやっているか</div>
            <div className="mt-1.5 text-[17px] font-bold leading-snug">{pl.purpose}</div>
          </div>
        )}
        <div className="text-[12px] font-semibold text-indigo-200">{pl.horizon}に目指す姿</div>
        <div className="mt-1.5 text-[19px] font-bold leading-snug">{pl.vision}</div>
        {step && (
          <div className="mt-4 rounded-xl bg-white/10 px-3.5 py-2.5 text-[12.5px] leading-relaxed">
            <span className="font-semibold text-indigo-200">いまのステップ（{step.label}）</span>
            <br />
            {step.text}
          </div>
        )}
        {pl.status === "下書き" && <div className="mt-3 text-[12px] text-amber-200">このプランはまだ下書きです。内容を確認して、下の「確認してほしいこと」から承認してください。</div>}
      </section>

      {/* 承認 */}
      <Section title="確認してほしいこと" sub={toApprove.length ? `${toApprove.length}件` : undefined}>
        {toApprove.length === 0 ? (
          <div className="rounded-2xl border bg-white px-4 py-6 text-center text-[13px] text-muted-foreground">いま承認が必要なものはありません</div>
        ) : (
          <div className="space-y-3">
            {toApprove.map((a) => {
              const project = mine.find((p) => p.id === a.projectId);
              const left = diffDays(now, a.due);
              return (
                <div key={a.id} className="rounded-2xl border-2 border-indigo-200 bg-white p-4 shadow-sm">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">{KIND_LABEL[a.kind]}</span>
                    <span className={`ml-auto text-[12px] font-semibold ${left < 0 ? "text-red-600" : "text-amber-700"}`}>{left < 0 ? `${-left}日 過ぎています` : `${md(a.due)}まで`}</span>
                  </div>
                  <div className="text-[15px] font-bold leading-snug">{a.title}</div>
                  {project && a.kind !== "project" && <div className="mt-0.5 text-[12px] text-muted-foreground">{project.title}</div>}
                  <div className="mb-3.5 mt-2.5">
                    <ApprovalDetail a={a} project={project} next={pl.next} />
                  </div>
                  <div className="mb-2 text-[11.5px] text-muted-foreground">WS：{a.ws ? "承認済み" : "まだ承認していません"}</div>
                  <ApproveButton approvalId={a.id} />
                </div>
              );
            })}
          </div>
        )}
        {waitingWs.length > 0 && (
          <div className="mt-3 rounded-xl bg-white px-4 py-3 text-[12.5px] text-slate-600">
            <b className="text-[12px] text-muted-foreground">承認済み・WSの承認待ち</b>
            {waitingWs.map((a) => (
              <div key={a.id} className="mt-1">
                ✓ {a.title}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* 現状：柱 */}
      <Section title="ゴールまでの現在地" sub="4つの柱の進み具合" id="plan">
        <div className="space-y-3">
          {pl.pillars.map((p) => {
            const v = Math.round(pillarProgress(p) * 100);
            return (
              <div key={p.id} className="rounded-2xl border bg-white p-4">
                <div className="flex items-baseline justify-between">
                  <b className="text-[15px]">{p.name}</b>
                  <span className="text-[17px] font-bold text-primary">{v}%</span>
                </div>
                <div className="mb-2 text-[12.5px] text-slate-500">{p.goal}</div>
                {p.kpis.map((k) => (
                  <div key={k.label} className="border-t border-slate-100 py-2.5">
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12.5px]">
                      <span className="text-slate-600">{k.label}</span>
                      <span className="whitespace-nowrap">
                        <b className="text-[14px]">{formatNow(k)}</b>
                        <span className="text-muted-foreground"> / {formatKpi(k.target, k.unit)}</span>
                      </span>
                    </div>
                    <Bar value={kpiProgress(k) * 100} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </Section>

      {/* ステップ */}
      <Section title="ゴールまでの道のり">
        <ol className="relative space-y-3 border-l-2 border-indigo-100 pl-5">
          {pl.steps.map((s, i) => (
            <li key={s.label} className="relative">
              <span className={`absolute -left-[27px] top-1 size-3 rounded-full border-2 ${i === cur ? "border-primary bg-primary" : "border-indigo-200 bg-white"}`} />
              <div className="text-[13px] font-bold">
                {s.label}
                {i === cur && <span className="ml-2 text-[11px] font-semibold text-primary">いまここ</span>}
              </div>
              <div className="text-[13px] leading-relaxed text-slate-600">{s.text}</div>
              {stepGoalLines(pl.steps, pl.pillars, i).length > 0 && <div className="mt-0.5 text-[12px] text-slate-500">{i === pl.steps.length - 1 ? "期限の目標" : "この時期の終わりの目標"}：{stepGoalLines(pl.steps, pl.pillars, i).join("／")}</div>}
              {mine
                .filter((p) => p.step === i && !p.pastPlan)
                .map((p) => (
                  <Link key={p.id} href={`/me/projects/${p.id}`} className="mt-1.5 flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.title}</span>
                    <Pill tone={p.phase >= 5 ? "done" : p.phase >= 3 ? "prog" : "wait"}>{PHASES[p.phase]}</Pill>
                  </Link>
                ))}
            </li>
          ))}
        </ol>
      </Section>

      {/* 予定 */}
      <Section title="これからの予定">
        {upcoming.length === 0 ? (
          <div className="rounded-2xl border bg-white px-4 py-6 text-center text-[13px] text-muted-foreground">予定はまだありません</div>
        ) : (
          <div className="divide-y rounded-2xl border bg-white">
            {upcoming.map((m) => (
              <Link key={m.project.id + m.date + m.label} href={`/me/projects/${m.project.id}`} className="flex items-center gap-3 px-4 py-3">
                <div className="w-12 shrink-0 text-center">
                  <b className="block text-[16px] leading-tight">{md(m.date)}</b>
                  <span className="text-[11px] text-muted-foreground">{weekday(m.date)}曜</span>
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold">{m.label}</div>
                  <div className="truncate text-[11.5px] text-muted-foreground">{m.project.title}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* 企画 */}
      <Section title="進めている企画">
        {active.length === 0 ? (
          <div className="rounded-2xl border bg-white px-4 py-6 text-center text-[13px] text-muted-foreground">進行中の企画はありません</div>
        ) : (
          <div className="space-y-3">
            {active.map((p) => {
              const n = nextMilestone(p, now);
              return (
                <Link key={p.id} href={`/me/projects/${p.id}`} className="block rounded-2xl border bg-white p-4">
                  <div className="flex items-center gap-2">
                    <Pill tone={p.phase >= 3 ? "prog" : "wait"}>{PHASES[p.phase]}</Pill>
                    <span className="ml-auto text-[11.5px] text-muted-foreground">{p.types.join("＋")}</span>
                  </div>
                  <div className="my-2 text-[15px] font-bold leading-snug">{p.title}</div>
                  {p.tasks.length > 0 && (
                    <div className="flex items-center gap-2">
                      <Bar value={progress(p)} className="flex-1" />
                      <span className="text-[11.5px] text-muted-foreground">{progress(p)}%</span>
                    </div>
                  )}
                  {n && (
                    <div className="mt-2 text-[12px] text-muted-foreground">
                      次：{md(n.date)} {n.label}
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        )}
        {done.length > 0 && (
          <div className="mt-3 rounded-xl bg-white px-4 py-3 text-[12.5px]">
            <b className="text-[12px] text-muted-foreground">終わった企画</b>
            {done.map((p) => (
              <Link key={p.id} href={`/me/projects/${p.id}`} className="mt-1 block text-primary">
                {p.title}
              </Link>
            ))}
          </div>
        )}
      </Section>

      {pl.past?.length ? (
        <Section title="これまでのプラン">
          <PastPlans plans={pl.past} />
        </Section>
      ) : null}

      <p className="mt-8 text-center text-[11px] text-muted-foreground">次のキャリアレビュー：{ymd(pl.nextReview)}</p>
    </>
  );
}
