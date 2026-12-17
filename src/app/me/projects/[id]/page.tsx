import { stepOf } from "@/lib/domain/plan-period";
import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/orpc/server";
import { fmt, isLate, md, openMilestones, progress, today, weekday } from "@/lib/domain/calc";
import { PHASES } from "@/lib/domain/constants";
import { Bar, Pill } from "@/components/app/ui";

/** アーティスト本人向けの企画の画面（読むだけ） */
export default async function MeProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let data;
  try {
    data = await api.projects.get({ id });
  } catch {
    notFound();
  }
  const { project: p, artist } = data;
  const now = today();
  const step = stepOf(artist.plan, p) ?? artist.plan.steps[0];
  const mineTasks = p.tasks.filter((t) => t.exec === "artist" && t.status !== "完了").sort((a, b) => a.due.localeCompare(b.due)).slice(0, 8);
  const upcoming = [...openMilestones(p)].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <>
      <Link href="/me" className="text-[12.5px] text-primary">
        ← 自分のページ
      </Link>
      <h1 className="mt-2 text-[20px] font-bold leading-snug">{p.title}</h1>
      <div className="mt-1 text-[12px] text-muted-foreground">
        {p.types.join("＋")} ・ {p.period}
      </div>

      {/* 段階 */}
      <div className="mt-4 flex gap-1">
        {PHASES.map((x, i) => (
          <div key={x} className="flex-1">
            <div className={`h-1.5 rounded-full ${i < p.phase ? "bg-emerald-500" : i === p.phase ? "bg-primary" : "bg-slate-200"}`} />
            <div className={`mt-1 text-center text-[10px] ${i === p.phase ? "font-bold text-primary" : "text-muted-foreground"}`}>{x}</div>
          </div>
        ))}
      </div>

      <section className="mt-4 rounded-2xl bg-indigo-50 p-4 text-[13px] leading-relaxed">
        <div className="text-[11.5px] font-bold text-indigo-700">何のための企画か</div>
        <div className="mt-1 font-semibold">
          {step.label}：{step.text}
        </div>
        {p.purpose.length > 0 && <div className="mt-1 text-indigo-800">{p.purpose.join("／")}</div>}
      </section>

      <section className="mt-5">
        <h2 className="mb-2.5 px-1 text-[15px] font-bold">この企画の目標</h2>
        <div className="space-y-2.5">
          {p.goals.map((g) => {
            const money = g.unit === "円以上";
            const r = p.review?.kpis.find((k) => k.label === g.label);
            const pillar = g.pillar ? artist.plan.pillars.find((x) => x.id === g.pillar) : null;
            const base = g.now ?? 0;
            return (
              <div key={g.id} className="rounded-2xl border bg-white p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <b className="text-[14px]">{g.label}</b>
                  {pillar && <span className="text-[11px] text-muted-foreground">柱：{pillar.name}</span>}
                </div>
                {money ? (
                  <div className="mt-1 text-[13px] text-slate-600">ライブ単体で赤字にしない</div>
                ) : (
                  <>
                    <div className="mt-1 text-[13px] text-slate-600">
                      いま {fmt(base)} → この企画で <b className="text-foreground">{fmt(g.target)}{g.unit}</b>
                    </div>
                  </>
                )}
                {r && (
                  <div className="mt-2 flex items-center gap-2 text-[13px]">
                    結果 <b>{r.result}</b>
                    <Pill tone={r.verdict.startsWith("達成") ? "done" : "wait"}>{r.verdict}</Pill>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {p.tasks.length > 0 && (
        <section className="mt-5 rounded-2xl border bg-white p-4">
          <div className="flex items-baseline justify-between">
            <b className="text-[14px]">全体の進み具合</b>
            <span className="text-[17px] font-bold text-primary">{progress(p)}%</span>
          </div>
          <Bar value={progress(p)} className="mt-2" />
        </section>
      )}

      {upcoming.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2.5 px-1 text-[15px] font-bold">主な予定</h2>
          <div className="divide-y rounded-2xl border bg-white">
            {upcoming.map((m) => (
              <div key={m.date + m.label} className={`flex items-center gap-3 px-4 py-3 ${m.date < now ? "opacity-50" : ""}`}>
                <div className="w-12 shrink-0 text-center">
                  <b className="block text-[16px] leading-tight">{md(m.date)}</b>
                  <span className="text-[11px] text-muted-foreground">{weekday(m.date)}曜</span>
                </div>
                <div className="text-[13.5px] font-semibold">{m.label}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {p.phase < 5 && mineTasks.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2.5 px-1 text-[15px] font-bold">
            本人が行うこと<small className="ml-2 text-[11.5px] font-normal text-muted-foreground">進み具合はWSの担当者が更新します</small>
          </h2>
          <div className="divide-y rounded-2xl border bg-white">
            {mineTasks.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 text-[13.5px]">{t.title}</div>
                <span className={`shrink-0 text-[12px] ${isLate(t, now) ? "font-bold text-red-600" : "text-muted-foreground"}`}>{md(t.due)}まで</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {p.review && (
        <section className="mt-5 rounded-2xl border bg-white p-4 text-[13px] leading-relaxed">
          <b className="text-[14px]">振り返り</b>
          {p.review.good.length > 0 && <div className="mt-2 text-[12px] font-semibold text-emerald-700">うまくいったこと</div>}
          {p.review.good.map((x) => (
            <div key={x}>・{x}</div>
          ))}
          {p.review.next.length > 0 && <div className="mt-2 text-[12px] font-semibold text-indigo-700">次に活かすこと</div>}
          {p.review.next.map((x) => (
            <div key={x}>・{x}</div>
          ))}
        </section>
      )}
    </>
  );
}
