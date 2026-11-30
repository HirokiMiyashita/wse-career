import { getArtistOr404 } from "@/server/queries";
import { PlanEditor } from "@/components/artist/plan-editor";

export default async function PlanEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const artist = await getArtistOr404(id);
  return <PlanEditor artist={artist} />;
}
