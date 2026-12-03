import { getArtistOr404 } from "@/server/queries";
import { PortfolioView } from "@/components/artist/portfolio-editor";

export default async function ArtistPortfolioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const artist = await getArtistOr404(id);
  return <PortfolioView artist={artist} />;
}
