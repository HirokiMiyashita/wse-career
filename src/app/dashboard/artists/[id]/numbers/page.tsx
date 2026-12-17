import { api } from "@/lib/orpc/server";
import { getArtistOr404 } from "@/server/queries";
import { ChartmetricFetch } from "@/components/artist/chartmetric-fetch";
import { MetricsBoard, SyncButton } from "@/components/artist/metrics-board";
import { MonthlyTargets } from "@/components/artist/monthly-targets";
import { TrendBoard } from "@/components/artist/trend-board";
import { KpiUpdates } from "@/components/artist/kpi-updates";
import { ReleaseEffects, TrackTable } from "@/components/artist/release-effects";
import { PlaylistPanel, RegionPanel } from "@/components/artist/audience-panels";
import { newPlaylists } from "@/lib/domain/audience";
import { today } from "@/lib/domain/calc";
import { kpiUpdates } from "@/lib/domain/chartmetric";
import { targetBuckets } from "@/lib/domain/trends";
import { isListenersKpi } from "@/lib/domain/types";
import { Empty, Panel } from "@/components/app/ui";

export default async function ArtistNumbersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [artist, series, trends] = await Promise.all([getArtistOr404(id), api.artists.metrics({ artistId: id }), api.artists.trends({ artistId: id })]);
  const linked = Boolean(artist.plan.chartmetric);
  const hasData = trends.listeners.last !== null || series.some((s) => s.points.length > 0);
  const path = artist.plan.listenersPath;
  const target = artist.plan.pillars.flatMap((p) => p.kpis).find(isListenersKpi)?.target;
  const listeners = series.find((s) => s.key === "spotify_listeners")?.points ?? [];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-start gap-x-3">
        <div className="min-w-72 flex-1">
          <ChartmetricFetch artist={artist} />
        </div>
        {linked && <SyncButton artistId={id} />}
      </div>
      <KpiUpdates artistId={id} updates={kpiUpdates(artist.plan)} />
      {hasData ? (
        <>
          <TrendBoard listeners={trends.listeners} plays={trends.plays} targets={path && target !== undefined ? targetBuckets(path, target) : undefined} streams={artist.plan.chartmetric?.streams} />
          <ReleaseEffects effects={trends.effects} className="mb-4" />
          <TrackTable tracks={artist.plan.chartmetric?.tracks} />
          <RegionPanel regions={artist.plan.chartmetric?.regions} className="mt-4" />
          <PlaylistPanel playlists={artist.plan.chartmetric?.playlists} fresh={newPlaylists(artist.plan, today())} className="my-4" />
          <MetricsBoard series={series} />
        </>
      ) : (
        <Empty title="数字がまだありません">{linked ? "「いま取り込む」を押すと、Chartmetric にある過去の分もまとめて取り込みます。" : "まず Chartmetric で、このアーティストを探して選んでください。"}</Empty>
      )}
      {path && target !== undefined && (
        <Panel title="月間リスナーの月ごとの目標" className="mt-4" bodyClassName="p-5">
          <MonthlyTargets path={path} target={target} actual={new Map(listeners.map((p) => [p.date.slice(0, 7), p.value]))} />
        </Panel>
      )}
    </>
  );
}
