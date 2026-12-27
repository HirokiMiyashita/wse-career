"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { SCOPE_LEVELS } from "@/lib/domain/constants";
import type { ScopeLevel } from "@/lib/domain/types";
import { Modal } from "@/components/app/overlay";
import { Pill } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Scope = Record<string, ScopeLevel>;

/** WS の業務範囲（企画のタスクに「個別協議」「WSの担当外」の注意を出すのに使う） */
export function ScopeCard({ artistId, scope, canEdit }: { artistId: string; scope: Scope | null; canEdit: boolean }) {
  const { run, pending } = useAction();
  const [draft, setDraft] = useState<Scope | null>(null);
  if (!scope)
    return (
      <section className="mt-4 rounded-xl border bg-card p-5 shadow-xs">
        <b>WSの業務範囲</b>
        <div className="mt-1 text-[12.5px] text-slate-500">契約内容に応じて設定します。</div>
      </section>
    );
  const by = (v: ScopeLevel) => Object.entries(scope).filter(([, x]) => x === v).map(([k]) => k);
  const groups: [ScopeLevel, string, "done" | "wait" | "todo"][] = [
    ["提供", "標準で提供", "done"],
    ["個別協議", "個別に協議", "wait"],
    ["担当外", "原則担当しない", "todo"],
  ];
  const save = () => draft && run(() => client.artists.updateScope({ artistId, scope: draft }), "業務範囲を保存しました").then((r) => r !== undefined && setDraft(null));
  return (
    <section className="mt-4 rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <b>WSの業務範囲</b>
          <span className="ml-2 text-xs text-muted-foreground">契約で決めた範囲。企画のタスクに「個別協議」「WSの担当外」の注意を出すのに使います</span>
        </div>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setDraft({ ...scope })}>
            変更する
          </Button>
        )}
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {groups.map(([v, label, tone]) => (
          <div key={v}>
            <Pill tone={tone}>
              {label}（{by(v).length}）
            </Pill>
            <div className="mt-1.5 text-xs leading-relaxed text-slate-500">{by(v).join("／")}</div>
          </div>
        ))}
      </div>

      {draft && (
        <Modal
          open
          onClose={() => setDraft(null)}
          title="WSの業務範囲を変更"
          sub="このアーティストだけに入ります。本人との契約に合わせてください。"
          footer={
            <>
              <span />
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setDraft(null)}>
                  キャンセル
                </Button>
                <Button disabled={pending} onClick={save}>
                  保存する
                </Button>
              </div>
            </>
          }
        >
          <div className="-mx-6">
            {Object.keys(draft).map((item) => (
              <div key={item} className="flex items-center gap-3 border-b border-slate-100 px-6 py-2">
                <span className="flex-1 text-[13px]">{item}</span>
                <div className="inline-flex rounded-lg border bg-muted p-0.5">
                  {SCOPE_LEVELS.map((v) => (
                    <button
                      key={v}
                      onClick={() => setDraft({ ...draft, [item]: v })}
                      className={cn("h-7 rounded-md px-2.5 text-xs font-semibold", draft[item] === v ? "bg-card text-foreground shadow-sm" : "text-slate-500")}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
}
