import { fmt, ymd } from "@/lib/domain/calc";
import { EFFECT_DAYS, RELEASE_LABEL, topTracks, type ReleaseEffect, type TrackStat } from "@/lib/domain/chartmetric";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/app/ui";

function Pair({ x, unit }: { x: { before: number; after: number } | null; unit: string }) {
  if (!x) return <span className="text-slate-400">データなし</span>;
  const d = x.after - x.before;
  return (
    <span className="whitespace-nowrap tabular-nums">
      {fmt(x.before)} → <b>{fmt(x.after)}</b>
      {unit}
      <span className={cn("block text-[12px]", d > 0 ? "text-emerald-700" : d < 0 ? "text-red-700" : "text-slate-500")}>
        {d > 0 ? "▲ +" : d < 0 ? "▼ −" : "± "}
        {fmt(Math.abs(d))}
        {x.before > 0 && `（${((Math.abs(d) / x.before) * 100).toFixed(1)}%）`}
      </span>
    </span>
  );
}

const th = "py-2 pr-4 font-medium";

/** リリース前後の変化の表 */
export function ReleaseEffects({ effects, className }: { effects: ReleaseEffect[]; className?: string }) {
  if (!effects.length) return null;
  return (
    <Panel title="リリース前後の変化" hint={`発売前の${EFFECT_DAYS}日と、発売日からの${EFFECT_DAYS}日`} className={className}>
      <div className="px-5 pb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-left text-[12px] text-slate-500">
              <tr className="border-b">
                <th className={th}>作品</th>
                <th className={cn(th, "text-right")}>月間リスナー</th>
                <th className={cn(th, "text-right")}>Spotify 再生数（主な曲）</th>
              </tr>
            </thead>
            <tbody>
              {effects.map((e) => (
                <tr key={e.date} className="border-b align-top last:border-0">
                  <td className="min-w-40 py-2 pr-4">
                    <b>{e.title}</b>
                    <span className="block text-[11.5px] text-slate-500">
                      {ymd(e.date)}・{RELEASE_LABEL[e.type]}
                      {e.overlaps.length > 0 && `・前後に「${e.overlaps.join("」「")}」も発売`}
                    </span>
                  </td>
                  {e.readyOn ? (
                    <td colSpan={2} className="py-2 pr-4 text-right text-slate-500">
                      {ymd(e.readyOn)} 以降に「いま取り込む」を押すと出ます
                    </td>
                  ) : (
                    <>
                      <td className="py-2 pr-4 text-right">
                        <Pair x={e.listeners} unit="人" />
                      </td>
                      <td className="py-2 pr-4 text-right">
                        <Pair x={e.plays} unit="回" />
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] text-slate-500">ライブやプレイリスト掲載など、同じ時期のほかの出来事の影響も含みます。リリースだけの効果とは限りません。</p>
      </div>
    </Panel>
  );
}

/** 主な曲の再生数の表 */
export function TrackTable({ tracks, className }: { tracks: TrackStat[] | undefined; className?: string }) {
  const rows = topTracks(tracks);
  if (!rows.length) return null;
  return (
    <Panel title="曲ごとの再生数" hint="Spotify・直近30日の多い順" className={className}>
      <div className="overflow-x-auto px-5 pb-4">
        <table className="w-full text-[13px]">
          <thead className="text-left text-[12px] text-slate-500">
            <tr className="border-b">
              <th className={th}>曲</th>
              <th className={th}>発売日</th>
              <th className={cn(th, "text-right")}>直近30日</th>
              <th className={cn(th, "text-right")}>累計</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="min-w-40 py-2 pr-4 font-medium">{t.title}</td>
                <td className="py-2 pr-4 whitespace-nowrap text-slate-500">{t.released ? ymd(t.released) : "—"}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{t.last30 === null ? "—" : `${fmt(t.last30)}回`}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{fmt(t.total)}回</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[12px] text-slate-500">累計の多い曲と、この1年に出た曲です。客演曲も含みます。</p>
      </div>
    </Panel>
  );
}
