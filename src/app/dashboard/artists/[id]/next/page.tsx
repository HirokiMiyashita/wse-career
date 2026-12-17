import { api } from "@/lib/orpc/server";
import { kpiUpdates } from "@/lib/domain/chartmetric";
import { today } from "@/lib/domain/calc";
import { getArtistOr404 } from "@/server/queries";
import { KpiUpdates } from "@/components/artist/kpi-updates";
import { NextPlanBanner } from "@/components/artist/next-plan-banner";
import { NextPlanEditor } from "@/components/artist/next-plan-editor";

export default async function NextPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [artist, projects, approvals] = await Promise.all([getArtistOr404(id), api.projects.list(), api.approvals.list()]);
  const now = today();
  const mine = projects.filter((p) => p.artistId === id && !p.pastPlan);
  return (
    <>
      <NextPlanBanner artist={artist} approvals={approvals} now={now} inEditor />
      <KpiUpdates artistId={id} updates={kpiUpdates(artist.plan)} />
      <NextPlanEditor
        // 保存・切り替えのあとは、新しい内容で開き直す
        key={`${artist.plan.past?.length ?? 0}:${artist.plan.next?.id ?? ""}`}
        artist={artist}
        active={mine.filter((p) => p.phase < 5).map((p) => ({ id: p.id, title: p.title, last: p.milestones.map((m) => m.date).sort().at(-1) ?? null }))}
        lessons={{ good: mine.flatMap((p) => p.review?.good ?? []), issues: mine.flatMap((p) => p.review?.issues ?? []), next: mine.flatMap((p) => p.review?.next ?? []) }}
      />
    </>
  );
}
