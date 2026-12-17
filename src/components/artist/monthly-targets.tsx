import { fmt, today } from "@/lib/domain/calc";
import { monthlyTargets, SCENARIOS, type ListenersPath } from "@/lib/domain/growth";
import { cn } from "@/lib/utils";

/** 月間リスナーの月ごとの目標。actual（月 → その月の最後の値）を渡すと、実績も並べる */
export function MonthlyTargets({ path, target, actual }: { path: ListenersPath; target: number; actual?: Map<string, number> }) {
  const rows = monthlyTargets(path, target);
  const now = today().slice(0, 7);
  const years = [...new Set(rows.map((r) => r.month.slice(0, 4)))];
  const open = rows.some((r) => r.month.startsWith(now.slice(0, 4))) ? now.slice(0, 4) : years[0];
  const scenario = SCENARIOS.find((s) => s.key === path.scenario)?.label;
  const adjusted = path.points.at(-1)?.value !== target;
  return (
    <div className="text-[13px]">
      <p className="mb-2 text-[12.5px] text-slate-500">
        「{scenario}」の案{adjusted && `を、最終目標${fmt(target)}人に合わせて調整したもの`}{path.retimed && "（期限の変更に合わせて引き直し済み）"}。似たアーティスト{path.basis.peers.length}人の伸び方から計算しています。
      </p>
      {years.map((y) => {
        const list = rows.filter((r) => r.month.startsWith(y));
        const gain = list.reduce((s, r) => s + r.diff, 0);
        return (
          <details key={y} open={y === open} className="border-t py-2">
            <summary className="cursor-pointer font-semibold">
              {y}年末 {fmt(list[list.length - 1].value)}人<span className="ml-2 text-[12px] font-normal text-slate-500">毎月およそ {signed(Math.round(gain / list.length))}人</span>
            </summary>
            <table className="mt-2 w-full">
              <thead className="text-left text-[12px] text-slate-500">
                <tr className="border-b">
                  <th className="py-1.5 font-medium">月末</th>
                  <th className="py-1.5 text-right font-medium">目標</th>
                  <th className="py-1.5 text-right font-medium">前の月から</th>
                  {actual && <th className="py-1.5 text-right font-medium">実績（目標との差）</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const a = actual?.get(r.month);
                  return (
                    <tr key={r.month} className={cn("border-b last:border-0", r.month === now && "bg-accent/60 font-semibold")}>
                      <td className="py-1.5">{Number(r.month.slice(5))}月</td>
                      <td className="py-1.5 text-right tabular-nums">{fmt(r.value)}人</td>
                      <td className="py-1.5 text-right text-slate-500 tabular-nums">{signed(r.diff)}</td>
                      {actual && (
                        <td className="py-1.5 text-right tabular-nums">
                          {a === undefined ? (
                            "—"
                          ) : (
                            <>
                              {fmt(a)}人<span className={cn("ml-1.5", a >= r.value ? "text-emerald-700" : "text-red-700")}>{signed(a - r.value)}</span>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        );
      })}
    </div>
  );
}
const signed = (n: number) => (n < 0 ? `−${fmt(-n)}` : `+${fmt(n)}`);
