import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicPortfolio } from "@/server/public-portfolio";
import { PortfolioLanding } from "@/components/artist/portfolio-landing";

// 公開をやめたらすぐ見えなくなるように、毎回読み直す
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getPublicPortfolio((await params).id);
  if (!p) return { title: "見つかりません", robots: { index: false } };
  const title = p.content.role ? `${p.content.name}（${p.content.role}）` : p.content.name;
  const description = p.design?.tagline ? `${p.design.tagline} ― ${p.content.purpose}` : p.content.purpose;
  return {
    title,
    description: description || undefined,
    // URL を渡した相手に見てもらうページなので、検索結果には出さない
    robots: { index: false, follow: false },
    openGraph: { title, description: description || undefined, type: "profile" },
    twitter: { card: "summary", title, description: description || undefined },
  };
}

export default async function PublicPortfolioPage({ params }: Props) {
  const p = await getPublicPortfolio((await params).id);
  if (!p) notFound();
  return <PortfolioLanding content={p.content} design={p.design} page />;
}
