import Link from "next/link";
import { headers } from "next/headers";
import { AccessCard } from "@/components/artist/access-card";
import { KpiButton } from "@/components/artist/plan-editor";
import { api } from "@/lib/orpc/server";
import { buildAgenda } from "@/lib/domain/agenda";
import { kpiUpdates } from "@/lib/domain/chartmetric";
import { moneyUpdates } from "@/lib/domain/money";
import { diffDays, nextMilestone, progress, today, ymd } from "@/lib/domain/calc";
import { NEXT_PLAN_REF, renewalText } from "@/lib/domain/plan-period";
import { NextPlanBanner } from "@/components/artist/next-plan-banner";
import { getArtistOr404 } from "@/server/queries";
import { getCurrentMember } from "@/server/members";
import { Button } from "@/components/ui/button";
import { CareerMap } from "@/components/artist/career-map";
import { DraftBanner } from "@/components/artist/draft-banner";
import { KpiUpdates } from "@/components/artist/kpi-updates";
import { ListenersCard } from "@/components/artist/listeners-card";
import { ReviewButton } from "@/components/artist/review-dialog";
import { ScopeCard } from "@/components/artist/scope-card";

export default async function ArtistPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [artist, artists, projects, approvals, access, trends, h, songs] = await Promise.all([getArtistOr404(id), api.artists.list(), api.projects.list(), api.approvals.list(), api.artists.access({ artistId: id }), api.artists.trends({ artistId: id }), headers(), api.library.songs({ artistId: id })]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const origin = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
  const me = await getCurrentMember();
  const pl = artist.plan;
  const now = today();
  const planApproval = approvals.find((a) => a.kind === "plan" && a.ref !== NEXT_PLAN_REF && a.artistId === id) ?? null;
  const cards = projects
    .filter((p) => p.artistId === id && !p.pastPlan)
    .map((p) => ({ id: p.id, title: p.title, types: p.types, phase: p.phase, step: p.step, pillars: p.pillars, progress: progress(p), hasPlan: p.tasks.length > 0, next: nextMilestone(p, now) }));

  return (
    <>
      {pl.status === "下書き" && planApproval && <DraftBanner approval={planApproval} reviewDate={pl.nextReview} />}
      <NextPlanBanner artist={artist} approvals={approvals} now={now} />
      <AccessCard artistId={id} artistName={artist.name} access={access} origin={origin} />
      <section className="rounded-xl border bg-linear-to-b from-white to-indigo-50/40 p-5 shadow-xs">
        {pl.purpose ? (
          <div className="mb-4 border-b border-indigo-100 pb-4">
            <div className="text-[12.5px] font-bold text-accent-foreground">何のために音楽をやっているか</div>
            <div className="mt-1.5 text-[19px] font-bold leading-normal tracking-tight">{pl.purpose}</div>
          </div>
        ) : (
          <div className="mb-3 text-[12.5px] text-slate-500">
            「何のために音楽をやっているか」がまだありません。
            <Link href={`/dashboard/artists/${id}/portfolio`} className="ml-1 font-semibold text-primary">
              ポートフォリオでインタビューから作る
            </Link>
          </div>
        )}
        <div className="text-[12.5px] font-bold text-accent-foreground">{pl.horizon}に目指す姿</div>
        <div className="mt-1.5 text-[22px] font-bold leading-normal tracking-tight">{pl.vision}</div>
      </section>

      <ListenersCard artistId={id} trend={trends.listeners} />

      <KpiUpdates artistId={id} updates={[...kpiUpdates(pl), ...moneyUpdates(id, pl, projects, now)]} />

      <CareerMap artist={artist} artists={artists} projects={cards} />

      <section className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5 shadow-xs">
        <div className="min-w-60 flex-1">
          <b>
            次のキャリアレビュー：{ymd(pl.nextReview)}（{diffDays(now, pl.nextReview) >= 0 ? `あと${diffDays(now, pl.nextReview)}日` : "期日を過ぎています"}）
          </b>
          <div className="text-[12.5px] text-slate-500">本人と柱の進み具合を確認し、ステップや企画を見直します。議題は自動で用意されます。</div>
        </div>
        <Button variant="outline" asChild>
          <Link href={`/dashboard/artists/${id}/review`}>議題を見る</Link>
        </Button>
        <KpiButton artist={artist} />
        <Button variant="outline" asChild>
          <Link href={`/dashboard/artists/${id}/edit`}>プランを見直す</Link>
        </Button>
        {!renewalText(pl, now) && (
          <Button variant="outline" asChild>
            <Link href={`/dashboard/artists/${id}/next`}>次のプランを作る</Link>
          </Button>
        )}
        <ReviewButton artist={artist} agenda={buildAgenda(artist, projects, approvals, now, songs)} />
      </section>
      <ScopeCard artistId={id} scope={pl.scope} canEdit={me?.kind === "employee" && me.status !== "disabled"} />
    </>
  );
}
