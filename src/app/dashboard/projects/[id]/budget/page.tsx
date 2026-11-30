import { budgetSum, yen } from "@/lib/domain/calc";
import { getProjectOr404 } from "@/server/queries";
import { Note } from "@/components/app/ui";
import { NoPlan } from "@/components/project/no-plan";
import { BudgetTable } from "@/components/project/budget-table";

export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project: p } = await getProjectOr404(id);
  if (!p.budget.length) return <NoPlan projectId={p.id} />;
  const total = budgetSum(p, "plan");
  const committed = budgetSum(p, "committed");
  const paid = budgetSum(p, "paid");
  const pendingIncrease = p.changes.filter((c) => c.status === "判断待ち").reduce((s, c) => s + c.cost, 0);
  const kpis = [
    ["承認済み予算", yen(total), "共同承認で確定", false],
    ["発注済み・見込", yen(committed), `予算の${total ? Math.round((committed / total) * 100) : 0}%`, false],
    ["支払済み", yen(paid), "経理担当から共有された値", false],
    ["判断待ちの増額", pendingIncrease ? `+${yen(pendingIncrease)}` : "なし", pendingIncrease ? "変更タブを確認" : "", pendingIncrease > 0],
  ] as const;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value, sub, alert]) => (
          <div key={label} className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="text-xs font-semibold text-muted-foreground">{label}</div>
            <div className={`mt-1 text-[22px] font-bold ${alert ? "text-red-600" : ""}`}>{value}</div>
            <div className="text-[11.5px] text-muted-foreground">{sub}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <BudgetTable project={p} />
        <div className="grid content-start gap-4">
          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <b>誰が判断するか</b>
            <div className="mt-2 text-[13px] leading-loose">
              <b>担当者が調整</b>：承認済み予算の範囲で、費目内の調整
              <br />
              <b>本人＋WSで判断</b>：予算超過、費目間の大きな移動、契約・権利を伴う支出、作品の方針に関わる変更
            </div>
            <Note tone="warn" className="mt-2.5">
              「大きな移動」の基準と、予算内でも事前承認が必要な契約・権利の範囲は未確定です。
            </Note>
          </section>
          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <b>このツールで扱わないこと</b>
            <div className="mt-1.5 text-[12.5px] text-slate-500">請求書の発行・入金確認・精算は扱いません。発注したら「発注済み・見込」に、支払いが済んだら経理担当から共有された金額を「支払済み」に入力します（表の数字をクリックして編集）。WSは月に1回、収支の状況を確認します。</div>
          </section>
        </div>
      </div>
    </>
  );
}
