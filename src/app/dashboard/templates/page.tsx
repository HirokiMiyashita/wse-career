import Link from "next/link";
import { api } from "@/lib/orpc/server";
import { getCurrentMember } from "@/server/members";
import { Empty, PageHeader, Tag } from "@/components/app/ui";
import { TemplateActions } from "@/components/templates/template-actions";
import { Button } from "@/components/ui/button";

export default async function TemplatesPage() {
  const [templates, me] = await Promise.all([api.templates.list(), getCurrentMember()]);
  const isAdmin = !!me?.is_admin;
  return (
    <>
      <PageHeader title="計画テンプレート" sub="計画を「テンプレートから作る」「AIの案から作る」ときに使う、タスクと予算の雛形です。編集できるのは管理者だけです" />
      {templates.length === 0 ? (
        <Empty title="テンプレートがありません">
          <Link href="/dashboard/templates/standard" className="text-primary underline">
            標準テンプレートを見る
          </Link>
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <section key={t.id} className="flex flex-col rounded-xl border bg-card p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <Link href={`/dashboard/templates/${t.id}`} className="text-[15px] font-bold hover:text-primary">
                  {t.name}
                </Link>
                {t.isDefault && <Tag variant="primary">既定</Tag>}
              </div>
              <div className="mt-1 flex-1 text-[12.5px] text-slate-500">{t.description}</div>
              <div className="mt-2 text-[11.5px] text-muted-foreground">
                タスクの雛形 {t.tasks.length} ・ 予算の項目 {t.budget.length}
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/dashboard/templates/${t.id}`}>{isAdmin ? "開いて編集" : "中身を見る"}</Link>
                </Button>
                {isAdmin && <TemplateActions id={t.id} isDefault={t.isDefault} />}
              </div>
            </section>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">既定のテンプレートは、計画を作るときに最初から選ばれ、AIの進め方の案にも使われます。</p>
    </>
  );
}
