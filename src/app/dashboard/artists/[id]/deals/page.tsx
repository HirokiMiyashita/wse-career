import { api } from "@/lib/orpc/server";
import { Note } from "@/components/app/ui";
import { DealsList } from "@/components/library/deals-list";

export default async function ArtistDealsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deals = await api.library.deals({ artistId: id });
  return (
    <>
      <Note className="mb-3">
        出演依頼やタイアップなど、外から来た案件です。WSが窓口となり交渉し、段階をクリックして進めます。表現の制約や競合条項がある案件は「本人と協議」にすると、「受諾判断」で本人＋WSの判断待ちに上がり、承認がそろうと「実施」に進みます。こちらから営業をかける案件は扱いません。
      </Note>
      <DealsList artistId={id} deals={deals} />
    </>
  );
}
