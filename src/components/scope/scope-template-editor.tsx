"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { SCOPE_LEVELS, type ScopeItem } from "@/lib/domain/constants";
import type { ScopeLevel } from "@/lib/domain/types";
import { Pill } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const GROUPS: { level: ScopeLevel; title: string; tone: "done" | "wait" | "todo" }[] = [
  { level: "提供", title: "標準で提供", tone: "done" },
  { level: "個別協議", title: "個別に協議", tone: "wait" },
  { level: "担当外", title: "原則担当しない", tone: "todo" },
];

/** 業務範囲のひな形。管理者が項目の追加・名前の変更・区分の変更・削除をして、保存するとひな形を上書きする */
export function ScopeTemplateEditor({ items, updatedAt, canEdit }: { items: ScopeItem[]; updatedAt: string | null; canEdit: boolean }) {
  const { run, pending } = useAction();
  const [edit, setEdit] = useState(false);
  const [rows, setRows] = useState(items);
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, patch: Partial<ScopeItem>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const changed = JSON.stringify(rows) !== JSON.stringify(items);

  function check(): string | null {
    const names = rows.map((r) => r.name.trim());
    if (!names.length) return "項目を1つ以上入れてください";
    if (names.some((n) => !n)) return "項目名が空の行があります";
    if (new Set(names).size !== names.length) return "同じ名前の項目があります";
    return null;
  }

  async function save() {
    const msg = check();
    setError(msg);
    if (msg) return;
    const r = await run(() => client.library.saveScopeTemplate({ items: rows.map((x) => ({ ...x, name: x.name.trim() })) }), "業務範囲のひな形を保存しました");
    if (r) setEdit(false);
  }

  return (
    <section className="rounded-xl border bg-card shadow-xs">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="text-xs text-muted-foreground">{updatedAt ? `最終更新：${new Date(updatedAt).toLocaleDateString("ja-JP")}` : "最初のひな形（WSの標準の範囲）を使っています"}</div>
        {canEdit && !edit && (
          <Button variant="outline" size="sm" onClick={() => (setRows(items), setEdit(true))}>
            編集する
          </Button>
        )}
      </header>

      {!edit ? (
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-3">
          {GROUPS.map((g) => {
            const names = items.filter((i) => i.level === g.level).map((i) => i.name);
            return (
              <div key={g.level} className="min-w-0">
                <Pill tone={g.tone}>
                  {g.title}（{names.length}）
                </Pill>
                <ul className="mt-2 space-y-1 text-[13px] text-slate-600">
                  {names.map((n) => (
                    <li key={n}>・{n}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <div>
          {GROUPS.map((g) => (
            <div key={g.level}>
              <div className="bg-slate-50 px-5 py-2 text-[12.5px] font-bold">{g.title}</div>
              {rows.map((r, i) =>
                r.level !== g.level ? null : (
                  <div key={i} className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-2">
                    <input
                      className="h-8 min-w-0 flex-1 basis-56 rounded-md border bg-white px-2 text-[13px] outline-none focus:border-primary"
                      value={r.name}
                      onChange={(e) => update(i, { name: e.target.value })}
                      placeholder="業務の名前"
                      aria-label="業務の名前"
                    />
                    <div className="inline-flex rounded-lg border bg-muted p-0.5">
                      {SCOPE_LEVELS.map((v) => (
                        <button key={v} type="button" onClick={() => update(i, { level: v })} className={cn("h-7 rounded-md px-2.5 text-xs font-semibold", r.level === v ? "bg-card text-foreground shadow-sm" : "text-slate-500")}>
                          {v}
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="px-1 text-[12px] text-slate-400 hover:text-red-600">
                      削除
                    </button>
                  </div>
                ),
              )}
              <div className="px-5 py-2">
                <button type="button" onClick={() => setRows([...rows, { name: "", level: g.level }])} className="text-[12.5px] font-semibold text-primary">
                  ＋ 項目を追加
                </button>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-5 py-3.5">
            <Button disabled={pending || !changed} onClick={save}>
              {pending ? "保存しています…" : "ひな形を上書きする"}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={() => (setRows(items), setError(null), setEdit(false))}>
              やめる
            </Button>
            {error && <span className="text-[12.5px] text-red-600">{error}</span>}
          </div>
        </div>
      )}
      <div className="px-5 pb-4 text-xs text-muted-foreground">ここでの区分は、タスクの担当を決めるときの注意表示に使われます。アーティストごとの調整は、追加するときの画面で行います。</div>
    </section>
  );
}
