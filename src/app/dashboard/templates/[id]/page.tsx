import Link from "next/link";
import { notFound } from "next/navigation";
import { api } from "@/lib/orpc/server";
import { today } from "@/lib/domain/calc";
import { STANDARD_TEMPLATE, type PlanTemplate } from "@/lib/domain/template";
import { getCurrentMember } from "@/server/members";
import { PageHeader, Tag } from "@/components/app/ui";
import { TemplateActions } from "@/components/templates/template-actions";
import { TemplateEditor } from "@/components/templates/template-editor";

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getCurrentMember();
  let template: PlanTemplate;
  if (id === "standard") template = { id: "standard", isDefault: false, ...STANDARD_TEMPLATE };
  else {
    try {
      template = await api.templates.get({ id });
    } catch {
      notFound();
    }
  }
  const isAdmin = !!me?.is_admin;
  return (
    <>
      <PageHeader
        crumb={[{ href: "/dashboard/templates", label: "計画テンプレート" }]}
        title={
          <span className="flex items-center gap-2">
            {template.name} {template.isDefault && <Tag variant="primary">既定</Tag>}
          </span>
        }
        sub="タスクと予算の雛形。保存すると、これから作る計画に使われます（作成済みの計画は変わりません）"
        actions={isAdmin && id !== "standard" ? <TemplateActions id={template.id} isDefault={template.isDefault} /> : <Link href="/dashboard/templates" className="text-sm text-primary">一覧へ</Link>}
      />
      <TemplateEditor key={template.id} template={template} canEdit={isAdmin} now={today()} />
    </>
  );
}
