import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CareerPlan, PortfolioDesign } from "@/lib/domain/types";
import { portfolioContent, type PortfolioContent } from "@/components/artist/portfolio-landing";

/**
 * 外部公開しているポートフォリオだけを読む（ログインなしで見られるページ用）。
 * RLS を通らない管理用クライアントで読むので、ここで公開中かを確かめ、ページに出す項目だけを返す。
 */
export const getPublicPortfolio = cache(async (id: string): Promise<{ content: PortfolioContent; design?: PortfolioDesign } | null> => {
  const { data } = await createAdminClient().from("artists").select("name, role, color, plan").eq("id", id).maybeSingle();
  const plan = data?.plan as CareerPlan | undefined;
  if (!data || !plan?.portfolio?.publishedAt) return null;
  return { content: portfolioContent({ name: data.name, role: data.role, color: data.color, plan }), design: plan.portfolio.design };
});
