"use client";

import { useRouter } from "next/navigation";
import { client } from "@/lib/orpc/client";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

/** テンプレートの操作（管理者）：複製・既定にする・削除 */
export function TemplateActions({ id, isDefault }: { id: string; isDefault: boolean }) {
  const router = useRouter();
  const { run, pending } = useAction();
  return (
    <span className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => client.templates.duplicate({ id }), "複製しました").then((r) => r && router.push(`/dashboard/templates/${r.id}`))}>
        複製
      </Button>
      {!isDefault && (
        <>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => client.templates.setDefault({ id }), "既定にしました")}>
            既定にする
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => confirm("このテンプレートを削除しますか？（作成済みの計画は変わりません）") && run(() => client.templates.remove({ id }), "削除しました").then((r) => r && router.push("/dashboard/templates"))}
          >
            削除
          </Button>
        </>
      )}
    </span>
  );
}
