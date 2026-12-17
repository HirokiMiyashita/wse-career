"use client";

import Link from "next/link";
import { client } from "@/lib/orpc/client";
import { NEXT_PLAN_REF, renewalText } from "@/lib/domain/plan-period";
import type { Approval, Artist } from "@/lib/domain/types";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

/** 次のプランの知らせ：考える時期・作成中・合意待ち */
export function NextPlanBanner({ artist, approvals, now, inEditor }: { artist: Artist; approvals: Approval[]; now: string; inEditor?: boolean }) {
  const { run, pending } = useAction();
  const text = renewalText(artist.plan, now);
  const next = artist.plan.next;
  const approval = next?.status === "合意待ち" ? approvals.find((a) => a.kind === "plan" && a.artistId === artist.id && a.ref === NEXT_PLAN_REF && !(a.ws && a.artist)) : undefined;
  if (!text || (inEditor && !approval)) return null;
  const toggle = (who: "ws" | "artist") => approval && run(() => client.approvals.toggle({ id: approval.id, who }), (r) => (r.confirmed ? "合意がそろい、次のプランに切り替わりました" : "記録しました"));
  const ok = "bg-emerald-600 hover:bg-emerald-700";
  return (
    <section className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-5">
      <div className="min-w-64 flex-1">
        <b>{text}</b>
        <div className="text-[12.5px] text-slate-600">
          {approval
            ? "合意がそろうと、いまのプランは履歴に移り、次のプランに切り替わります。それまでは、いまのプランのまま進みます。"
            : next
              ? "いまのプランはそのまま動いています。書き終えたら合意に出してください。"
              : "いまのプランの達成を確かめて振り返り、新しい現在地から次の1〜5年のプランを作ります。"}
        </div>
      </div>
      {!inEditor && (
        <Button variant={approval ? "outline" : "default"} asChild>
          <Link href={`/dashboard/artists/${artist.id}/next`}>{approval ? "内容を見る・直す" : next ? "続きを書く" : "次のプランを作る"}</Link>
        </Button>
      )}
      {approval && (
        <>
          <Button variant={approval.ws ? "default" : "outline"} className={approval.ws ? ok : ""} disabled={pending} onClick={() => toggle("ws")}>
            {approval.ws ? "✓ WS確認済み" : "WSとして確認"}
          </Button>
          <Button variant={approval.artist ? "default" : "outline"} className={approval.artist ? ok : ""} disabled={pending || approval.artistVia === "app"} onClick={() => toggle("artist")}>
            {approval.artist ? "✓ 本人の合意あり" : "本人の合意を記録"}
          </Button>
        </>
      )}
    </section>
  );
}
