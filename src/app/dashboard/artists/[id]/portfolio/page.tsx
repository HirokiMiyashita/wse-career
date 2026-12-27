import { headers } from "next/headers";
import { getArtistOr404 } from "@/server/queries";
import { getCurrentMember } from "@/server/members";
import { PortfolioView } from "@/components/artist/portfolio-editor";

export default async function ArtistPortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [artist, me, h] = await Promise.all([getArtistOr404(id), getCurrentMember(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const origin = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
  return <PortfolioView artist={artist} canPublish={me?.kind === "employee" && me.status !== "disabled"} origin={origin} />;
}
