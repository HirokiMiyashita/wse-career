import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentMember } from "@/server/members";
import { signOut } from "@/app/dashboard/actions";
import { ArtistAvatar } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { JoinForm } from "./join-form";
import { findArtistLink } from "./link";

/** 本人用のURL。初回はここで登録し、以降はログインして自分のページへ */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await findArtistLink(token);
  if (!link.ok)
    return (
      <Card>
        <CardHeader>
          <CardTitle>このURLは使えません</CardTitle>
          <CardDescription>{link.message}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild variant="outline" className="w-full">
            <Link href="/login?next=/me">登録済みの方はログイン</Link>
          </Button>
        </CardFooter>
      </Card>
    );

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const member = await getCurrentMember();
    if (member?.kind === "artist" && member.artist_id === link.artistId) redirect("/me");
    return (
      <Card>
        <CardHeader>
          <CardTitle>別のアカウントでログイン中です</CardTitle>
          <CardDescription>
            {user.email} でログインしています。{link.artistName}さんのページを開くには、ログアウトしてから、このURLをもう一度開いてください。
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <form action={signOut} className="w-full">
            <Button type="submit" variant="outline" className="w-full">
              ログアウト
            </Button>
          </form>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="mb-2 flex items-center gap-2.5">
          <ArtistAvatar name={link.artistName} color={link.artistColor} />
          <b className="text-[15px]">{link.artistName}</b>
        </div>
        <CardTitle>{link.artistName}さんのページです</CardTitle>
        <CardDescription>WSと一緒に作ったキャリアプランのゴールと現在地、これからの予定を確認できます。承認をお願いすることもあります。最初の1回だけ、ログインに使うメールアドレスとパスワードを決めてください。</CardDescription>
      </CardHeader>
      <JoinForm token={token} />
      <CardContent className="pt-0 text-center text-sm text-muted-foreground">
        登録済みの方は{" "}
        <Link href="/login?next=/me" className="underline">
          ログイン
        </Link>
      </CardContent>
    </Card>
  );
}
