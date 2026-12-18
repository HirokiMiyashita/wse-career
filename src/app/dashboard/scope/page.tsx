import { api } from "@/lib/orpc/server";
import { getCurrentMember } from "@/server/members";
import { PageHeader } from "@/components/app/ui";
import { ScopeTemplateEditor } from "@/components/scope/scope-template-editor";

export default async function ScopePage() {
  const [scope, me] = await Promise.all([api.library.scopeTemplate(), getCurrentMember()]);
  return (
    <>
      <PageHeader
        title="業務範囲"
        sub="新しいアーティストを追加するときに入る、WSの業務範囲のひな形です。保存すると、ひな形がこの内容に置き換わります。すでに登録済みのアーティストの業務範囲は変わりません。編集できるのは管理者だけです"
      />
      <ScopeTemplateEditor items={scope.items} updatedAt={scope.updatedAt} canEdit={!!me?.is_admin && me.status !== "disabled"} />
    </>
  );
}
