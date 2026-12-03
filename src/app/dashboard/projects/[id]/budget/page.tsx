import Link from "next/link";
import { budgetSum, yen } from "@/lib/domain/calc";
import { api } from "@/lib/orpc/server";
import { getProjectOr404 } from "@/server/queries";
import { Note } from "@/components/app/ui";
import { NoPlan } from "@/components/project/no-plan";
import { BudgetTable } from "@/components/project/budget-table";

export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ project: p }, projects, artists] = await Promise.all([getProjectOr404(id), api.projects.list(), api.artists.list()]);
  if (!p.budget.length) return <NoPlan projectId={p.id} />;
  // ほかの企画で記録した内訳のうち、この企画と同じ費目のもの（次に予算を組むときの参考）
  const cats = new Set(p.budget.map((b) => b.category));
  const artistName = new Map(artists.map((a) => [a.id, a.name]));
  const past = projects
    .filter((x) => x.id !== p.id)
    .flatMap((x) => x.budget.filter((b) => b.breakdown && cats.has(b.category)).map((b) => ({ project: x, line: b, bd: b.breakdown! })))
    .sort((a, b) => b.bd.recordedAt.localeCompare(a.bd.recordedAt))
    .slice(0, 8);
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
            <b>内訳の記録（振り返り用）</b>
            <div className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
              納品後に届いた明細書・請求書を、項目の「明細を読み込む」から入れると、AIが内訳（内容・依頼先・金額）を読み取ります。確認して保存すると、項目の「▸ 内訳」で開いて見られます。予算の金額は変わりません。
              <br />
              請求書の発行・入金確認・精算は扱いません。発注したら「発注済み・見込」に、支払いが済んだら経理担当から共有された金額を「支払済み」に入力します（表の数字をクリックして編集）。WSは月に1回、収支の状況を確認します。
            </div>
          </section>
          <section className="rounded-xl border bg-card p-5 shadow-xs">
            <b>ほかの企画の内訳（同じ費目）</b>
            {past.length ? (
              <div className="mt-2 space-y-3">
                {past.map(({ project: x, line, bd }) => (
                  <div key={`${x.id}-${line.item}`} className="border-t border-slate-100 pt-2.5 first:border-t-0 first:pt-0">
                    <Link href={`/dashboard/projects/${x.id}/budget`} className="text-[12.5px] font-semibold hover:text-primary">
                      {artistName.get(x.artistId) ?? ""}・{x.title}
                    </Link>
                    <div className="text-[11.5px] text-muted-foreground">
                      {line.category}・{line.item}
                      {bd.issuer && `（${bd.issuer}）`} 計 {yen(bd.items.reduce((s, i) => s + i.amount, 0))}
                    </div>
                    <ul className="mt-1 space-y-0.5 text-[12px] text-slate-600">
                      {bd.items.slice(0, 6).map((i, j) => (
                        <li key={j} className="flex justify-between gap-2">
                          <span className="min-w-0 truncate">
                            {i.label}
                            {i.vendor && <span className="text-slate-400">／{i.vendor}</span>}
                          </span>
                          <span className="shrink-0">{yen(i.amount)}</span>
                        </li>
                      ))}
                      {bd.items.length > 6 && <li className="text-slate-400">ほか{bd.items.length - 6}件</li>}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-1.5 text-[12.5px] text-slate-500">まだありません。ほかの企画で内訳を記録すると、同じ費目のものがここに出ます（どこに・誰に・いくらかかったかの参考に）。</div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
