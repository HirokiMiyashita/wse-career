import { redirect } from "next/navigation";
import { api } from "@/lib/orpc/server";
import { ToastProvider } from "@/components/app/overlay";
import { ArtistAvatar } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { getCurrentMember } from "@/server/members";
import { signOut } from "@/app/dashboard/actions";

/** アーティスト本人の画面（スマホ向け）。自分の現状とゴールの確認と、本人としての承認だけを行う */
export default async function MeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const member = await getCurrentMember();
  if (!member || member.status === "disabled") redirect("/auth/error?reason=no_member");
  if (member.status === "invited" || !member.display_name) redirect("/welcome");
  if (member.kind !== "artist") redirect("/dashboard");

  const artists = await api.artists.list();
  const artist = artists.find((a) => a.id === member.artist_id);

  return (
    <ToastProvider>
      <div className="min-h-svh bg-slate-50">
        <header className="sticky top-0 z-30 border-b bg-white/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-md items-center gap-2.5 px-4">
            {artist ? <ArtistAvatar name={artist.name} color={artist.color} /> : <span className="flex size-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">WS</span>}
            <div className="min-w-0 flex-1">
              <b className="block truncate text-[15px] leading-tight">{artist?.name ?? member.display_name}</b>
              <span className="text-[11px] text-muted-foreground">WSE Career</span>
            </div>
            <form action={signOut}>
              <Button variant="ghost" size="sm" type="submit" className="text-xs text-muted-foreground">
                ログアウト
              </Button>
            </form>
          </div>
        </header>
        <main className="mx-auto max-w-md px-4 pb-16 pt-4">
          {artist ? (
            children
          ) : (
            <div className="rounded-2xl border bg-white p-6 text-center text-sm text-slate-500">あなたのキャリアプランはまだ作られていません。WSの担当者が作成すると、ここに表示されます。</div>
          )}
        </main>
      </div>
    </ToastProvider>
  );
}
