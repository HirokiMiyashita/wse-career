"use client";

import { client } from "@/lib/orpc/client";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/app/use-action";

/** 本人として承認する */
export function ApproveButton({ approvalId }: { approvalId: string }) {
  const { run, pending } = useAction();
  return (
    <Button
      className="h-11 w-full text-[15px]"
      disabled={pending}
      onClick={() => {
        if (confirm("この内容を、本人として承認しますか？")) run(() => client.approvals.toggle({ id: approvalId, who: "artist" }), (r) => (r.confirmed ? "承認しました。WSの承認とそろったので確定しました" : "承認しました。WSの承認を待っています"));
      }}
    >
      {pending ? "記録しています…" : "本人として承認する"}
    </Button>
  );
}
