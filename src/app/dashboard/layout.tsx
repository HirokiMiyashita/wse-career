import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { api } from "@/lib/orpc/server";
import { AiPanel } from "@/components/app/ai-panel";
import { ToastProvider } from "@/components/app/overlay";
import { Sidebar } from "@/components/app/sidebar";
import { Button } from "@/components/ui/button";
import { today, ymd, weekday } from "@/lib/domain/calc";
import { getCurrentMember, memberName } from "@/server/members";
import { signOut } from "./actions";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // proxy.ts でも保護しているが、念のためサーバー側でも確認する
  if (!user) redirect("/login?next=/dashboard");

  // 招待を受けた人は、表示名とパスワードを設定するまで画面に入れない
  const member = await getCurrentMember();
  if (!member || member.status === "disabled") redirect("/auth/error?reason=no_member");
  if (member.status === "invited" || !member.display_name) redirect("/welcome");
  // アーティストは本人用の画面へ
  if (member.kind === "artist") redirect("/me");

  const [artists, projects, approvals] = await Promise.all([api.artists.list(), api.projects.list(), api.approvals.list()]);
  const now = today();

  return (
    <ToastProvider>
      <div className="flex min-h-svh flex-col md:flex-row">
        <Sidebar
          email={memberName(member)}
          isAdmin={member.is_admin}
          pending={approvals.filter((a) => !(a.ws && a.artist)).length}
          artists={artists.map((a) => ({ id: a.id, name: a.name, color: a.color, label: a.plan.status === "下書き" ? "下書き" : a.plan.horizon.slice(0, 4) }))}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-1.5 text-xs text-muted-foreground md:px-8">
            <span>AIの回答や案は下書きです。確かめてから使ってください</span>
            <span className="flex items-center gap-3">
              <span className="hidden sm:inline">
                {ymd(now)}（{weekday(now)}）
              </span>
              <form action={signOut}>
                <Button variant="outline" size="sm" type="submit" className="h-7 bg-white text-xs">
                  ログアウト
                </Button>
              </form>
            </span>
          </header>
          <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-28 pt-6 md:px-8">{children}</main>
        </div>
      </div>
      <AiPanel
        artists={artists.map((a) => ({ id: a.id, name: a.name, horizon: a.plan.horizon, nextStepLabel: a.plan.steps[1]?.label ?? null }))}
        projects={projects.map((p) => ({ id: p.id, title: p.title, artistId: p.artistId, hasPlan: p.tasks.length > 0, hasLive: p.goals.some((g) => g.pillar === "live" && g.unit === "人") }))}
      />
    </ToastProvider>
  );
}
