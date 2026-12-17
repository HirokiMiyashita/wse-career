import { fmt, ymd } from "@/lib/domain/calc";
import { countryShares, domesticAreas, PLAYLIST_PLATFORMS, sharePct, type AreaShare, type PlaylistEntry, type Regions } from "@/lib/domain/audience";
import { cn } from "@/lib/utils";
import { Panel, Tag } from "@/components/app/ui";

const AREAS_SHOWN = 10;

function Ranking({ title, rows }: { title: string; rows: AreaShare[] }) {
  const max = rows[0]?.share ?? 1;
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[12px] font-medium text-slate-500">{title}</div>
      {rows.length === 0 && <div className="py-3 text-[13px] text-slate-500">データがありません</div>}
      <ol>
        {rows.slice(0, AREAS_SHOWN).map((r, i) => (
          <li key={r.name} className="flex items-center gap-3 border-b py-2 text-[13px] last:border-0">
            <span className="w-5 shrink-0 text-right tabular-nums text-slate-500">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">
                  <b>{r.name}</b>
                  {r.cities.length > 0 && <span className="ml-2 text-[11.5px] text-slate-500">{r.cities.join("・")}</span>}
                </span>
                <span className="shrink-0 tabular-nums">{sharePct(r.share)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (r.share / max) * 100)}%` }} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** リスナーの多い地域。人数は推定が多いので、順位と割合だけを見せる */
export function RegionPanel({ regions, className }: { regions: Regions | undefined; className?: string }) {
  if (!regions || (!regions.cities.length && !regions.countries.length)) return null;
  return (
    <Panel title="リスナーの多い地域" hint={`Spotify・${ymd(regions.date)} 時点。会場選びやツアーの順番の参考に`} className={className}>
      <div className="px-5 pb-4">
        <div className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-2">
          <Ranking title="国内（都道府県）" rows={domesticAreas(regions)} />
          <Ranking title="国" rows={countryShares(regions)} />
        </div>
        <p className="mt-2 text-[12px] text-slate-500">
          割合は、Chartmetric の上位の都市・国に入った分だけで計算しています。人数の多くは Chartmetric の推定です。順位と大まかな差を見るもので、動員の見込みには使えません。
        </p>
      </div>
    </Panel>
  );
}

const th = "py-2 pr-4 font-medium";
/** 載っているプレイリスト（編集部・有力なものだけ） */
export function PlaylistPanel({ playlists, fresh, className }: { playlists: PlaylistEntry[] | undefined; fresh: PlaylistEntry[]; className?: string }) {
  if (!playlists) return null;
  const isNew = new Set(fresh);
  return (
    <Panel title="載っているプレイリスト" hint="この1年に載り、いまも載っているもの" className={className}>
      <div className="px-5 pb-4">
        {playlists.length === 0 ? (
          <div className="py-3 text-[13px] text-slate-500">編集部や有力なプレイリストには、いまのところ載っていません</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-slate-500">
                <tr className="border-b">
                  <th className={th}>プレイリスト</th>
                  <th className={th}>曲</th>
                  <th className={th}>載った日</th>
                  <th className={cn(th, "text-right")}>フォロワー</th>
                </tr>
              </thead>
              <tbody>
                {playlists.map((p) => (
                  <tr key={`${p.platform}${p.id}`} className="border-b align-top last:border-0">
                    <td className="min-w-44 py-2 pr-4">
                      <b>{p.name}</b> {isNew.has(p) && <Tag variant="primary">新しい</Tag>}
                      <span className="block text-[11.5px] text-slate-500">
                        {PLAYLIST_PLATFORMS[p.platform]}・{p.editorial ? "編集部" : p.owner}
                      </span>
                    </td>
                    <td className="min-w-44 py-2 pr-4 text-slate-600">{p.tracks.join("、")}</td>
                    <td className="py-2 pr-4 whitespace-nowrap text-slate-500">{ymd(p.addedAt)}</td>
                    <td className="py-2 pr-4 text-right whitespace-nowrap tabular-nums">{p.followers === null ? "—" : `${fmt(p.followers)}人`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[12px] text-slate-500">Spotify と Apple Music の、編集部や有力な作り手のものだけです。個人が作ったものは含みません。前のレビューのあとに見つかったものは、次のレビューの議題に出ます。</p>
      </div>
    </Panel>
  );
}
