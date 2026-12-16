import { api } from "@/lib/orpc/server";
import { getArtistOr404 } from "@/server/queries";
import { ChartmetricFetch } from "@/components/artist/chartmetric-fetch";
import { MetricsBoard, SyncButton } from "@/components/artist/metrics-board";
import { Empty } from "@/components/app/ui";

export default async function ArtistNumbersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [artist, series] = await Promise.all([getArtistOr404(id), api.artists.metrics({ artistId: id })]);
  const linked = Boolean(artist.plan.chartmetric);
  const hasData = series.some((s) => s.points.length > 0);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-start gap-x-3">
        <div className="min-w-72 flex-1">
          <ChartmetricFetch artist={artist} />
        </div>
        {linked && <SyncButton artistId={id} />}
      </div>
      {hasData ? (
        <MetricsBoard series={series} />
      ) : (
        <Empty title="数字がまだありません">{linked ? "「いま取り込む」を押すと、過去2年分までさかのぼって取り込みます。" : "まず Chartmetric で、このアーティストを探して選んでください。"}</Empty>
      )}
    </>
  );
}
