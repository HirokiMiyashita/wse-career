import { formatKpi, formatNow, ymd } from "@/lib/domain/calc";
import { countReached, kpiVerdict } from "@/lib/domain/plan-period";
import type { PastPlan, Pillar, PlanReview } from "@/lib/domain/types";
import { Pill } from "@/components/app/ui";

/** 柱の指標ごとの達成の判定。スマホでも読めるように、表ではなく行で並べる */
export function PlanResults({ pillars }: { pillars: Pillar[] }) {
  return (
    <div>
      {pillars.map((p) =>
        p.kpis.map((k) => {
          const v = kpiVerdict(k);
          return (
            <div key={`${p.id}${k.label}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 py-2 text-[13px] last:border-0">
              <span className="min-w-44 flex-1">
                <span className="mr-2 text-[11.5px] text-slate-500">{p.name}</span>
                <b>{k.label}</b>
              </span>
              <span className="tabular-nums text-slate-600">
                {k.unset ? "未入力" : formatKpi(k.base, k.unit)} → <b className="text-foreground">{formatNow(k)}</b>
                <span className="text-slate-500"> / 目標 {formatKpi(k.target, k.unit)}</span>
              </span>
              <Pill tone={v.text === "達成" ? "done" : v.text === "未達" ? "late" : "wait"}>{v.text === "未達" ? `未達（${v.pct}%まで）` : v.text}</Pill>
            </div>
          );
        }),
      )}
    </div>
  );
}

export function ReviewLists({ review }: { review: PlanReview }) {
  const rows = [
    ["できたこと", review.good],
    ["課題", review.issues],
    ["次に活かすこと", review.next],
  ] as const;
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {rows.map(([title, xs]) => (
        <div key={title} className="rounded-lg bg-slate-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-slate-600">
          <b className="mb-1 block text-xs">{title}</b>
          {xs.length ? xs.map((x, i) => <div key={i}>・{x}</div>) : "—"}
        </div>
      ))}
    </div>
  );
}

/** 終わったプランの履歴 */
export function PastPlans({ plans }: { plans: PastPlan[] | undefined }) {
  if (!plans?.length) return null;
  return (
    <div className="space-y-3">
      {plans.map((p) => {
        const kpis = p.pillars.flatMap((x) => x.kpis);
        return (
          <details key={p.id} className="rounded-xl border bg-card p-5 shadow-xs">
            <summary className="cursor-pointer">
              <b>{p.horizon}までのプラン</b>
              <span className="ml-2 text-[12px] text-slate-500">
                {p.startedAt ? `${ymd(p.startedAt)}〜` : "〜"}
                {ymd(p.closedAt)}・指標{kpis.length}のうち{countReached(kpis)}を達成
              </span>
              <span className="mt-1 block text-[13.5px] font-semibold leading-relaxed">{p.vision}</span>
            </summary>
            <div className="mt-3 space-y-4">
              <PlanResults pillars={p.pillars} />
              <ReviewLists review={p.review} />
              <div className="text-[12.5px] leading-relaxed text-slate-600">
                <b className="mb-1 block text-xs">ステップと、終わった企画</b>
                {p.steps.map((s, i) => (
                  <div key={i}>
                    ・{s.label}：{s.text}
                    {p.projects.filter((x) => x.step === i).length > 0 && <span className="text-slate-500">（{p.projects.filter((x) => x.step === i).map((x) => x.title).join("、")}）</span>}
                  </div>
                ))}
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}
