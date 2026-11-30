import { api } from "@/lib/orpc/server";
import { Note } from "@/components/app/ui";
import { SongsTable } from "@/components/library/songs-table";

export default async function ArtistSongsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [songs, projects] = await Promise.all([api.library.songs({ artistId: id }), api.projects.list()]);
  const mine = projects.filter((p) => p.artistId === id && p.phase < 5).map((p) => ({ id: p.id, title: p.title }));
  return (
    <>
      <Note tone="warn" className="mb-3">
        収録候補に入った曲だけを管理します（日常のデモ制作は対象外）。「買い切り」の範囲は契約によって異なります。独占利用・著作権・原盤・印税分配を一括で取得したと推定せず、項目ごとに確認します。権利の確認が残っている曲は、企画の計画チェックに出ます。
      </Note>
      <SongsTable artistId={id} songs={songs} projects={mine} />
    </>
  );
}
