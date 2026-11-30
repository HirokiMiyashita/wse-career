import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** 本人用のURLから登録したあと：確認メールの案内 */
export default async function JoinSentPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle>確認メールを送りました</CardTitle>
        <CardDescription>
          {email ? `${email} に` : ""}届いたメールのリンクを開くと、自分のページが使えるようになります。リンクは、登録したのと同じブラウザで開いてください。
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        メールが届かない場合は、迷惑メールフォルダを確認してください。リンクを開いたあとは、
        <Link href="/login?next=/me" className="underline">
          ログイン
        </Link>
        からも自分のページに入れます。
      </CardContent>
    </Card>
  );
}
