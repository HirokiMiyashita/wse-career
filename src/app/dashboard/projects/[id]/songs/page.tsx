import { api } from "@/lib/orpc/server";
import { getProjectOr404 } from "@/server/queries";
import { Note } from "@/components/app/ui";
import { SongsTable } from "@/components/library/songs-table";

export default async function ProjectSongsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ project }, songs] = await Promise.all([getProjectOr404(id), api.library.songs({ projectId: id })]);
  const task = project.tasks.find((t) => /収録曲の確定/.test(t.title));
  return (
    <>
      <Note className="mb-3">
        この企画の収録候補です。{task ? `「${task.title}」（${task.status}）で決めた曲をここに入れ、` : ""}曲ごとに制作段階と権利の確認を進めます。権利の確認が残っている曲は、概要の計画チェックに出ます。
      </Note>
      <SongsTable artistId={project.artistId} songs={songs} projectId={id} />
    </>
  );
}
