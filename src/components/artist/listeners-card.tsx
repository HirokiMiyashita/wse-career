import Link from "next/link";
import { fmt, ymd } from "@/lib/domain/calc";
import { bucketLabel, type Trend } from "@/lib/domain/trends";

/** キャリアプランの画面に出す、月間リスナーの小さなグラフ。詳しくは「数字」で見る */
export function ListenersCard({ artistId, trend }: { artistId: string; trend: Trend }) {
  const rows = trend.month.slice(-12);
  if (rows.length < 2 || !trend.last) return null;
  const values = rows.map((r) => r.value);
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const points = rows.map((r, i) => `${(i / (rows.length - 1)) * 100},${36 - ((r.value - lo) / span) * 32}`).join(" ");
  const diff = values[values.length - 1] - values[0];
  return (
    <Link href={`/dashboard/artists/${artistId}/numbers`} className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card p-5 shadow-xs hover:border-primary">
      <span className="min-w-44">
        <span className="block text-[12.5px] text-slate-500">Spotify 月間リスナー（{ymd(trend.last)} 時点）</span>
        <span className="block text-[22px] font-bold tracking-tight">{fmt(values[values.length - 1])}人</span>
        <span className="block text-[12px] text-slate-500">
          {bucketLabel(rows[0].key)}末から{" "}
          <span className={diff > 0 ? "text-emerald-700" : diff < 0 ? "text-red-700" : ""}>
            {diff > 0 ? "▲ +" : diff < 0 ? "▼ −" : "± "}
            {fmt(Math.abs(diff))}人
          </span>
        </span>
      </span>
      <svg className="h-14 min-w-40 flex-1 overflow-visible" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
        <polyline points={points} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="text-[12.5px] font-semibold text-primary">日・月・年の推移を見る →</span>
    </Link>
  );
}
