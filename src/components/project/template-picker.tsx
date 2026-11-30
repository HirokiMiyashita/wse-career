"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { client } from "@/lib/orpc/client";
import type { PlanTemplate } from "@/lib/domain/template";
import { Modal } from "@/components/app/overlay";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** テンプレートの一覧を読む（既定が先頭） */
export function useTemplates() {
  const [list, setList] = useState<PlanTemplate[] | null>(null);
  useEffect(() => {
    let alive = true;
    client.templates.list().then((x) => alive && setList(x.length ? x : null)).catch(() => alive && setList(null));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** テンプレートの選択肢（ラジオ） */
export function TemplateChoices({ list, value, onChange }: { list: PlanTemplate[] | null; value: string | null; onChange: (id: string) => void }) {
  if (!list) return <div className="text-[12.5px] text-muted-foreground">標準テンプレートを使います</div>;
  return (
    <div className="space-y-1.5">
      {list.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={cn("block w-full rounded-lg border-[1.5px] px-3.5 py-2.5 text-left", (value ?? list[0]?.id) === t.id ? "border-primary bg-accent" : "hover:border-indigo-200")}
        >
          <b className="text-[13.5px]">{t.name}</b>
          {t.isDefault && <span className="ml-2 text-[11px] text-primary">既定</span>}
          <div className="mt-0.5 text-[12px] text-slate-500">{t.description}</div>
          <div className="mt-0.5 text-[11.5px] text-muted-foreground">タスクの雛形 {t.tasks.length} ・ 予算の項目 {t.budget.length}</div>
        </button>
      ))}
    </div>
  );
}

/** 「テンプレートから作る」：テンプレートを選んで計画を作る */
export function TemplatePicker({ onPick, onClose, pending }: { onPick: (templateId: string | undefined) => void; onClose: () => void; pending: boolean }) {
  const list = useTemplates();
  const [value, setValue] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title="テンプレートから作る"
      sub="選んだテンプレートの標準の流れで、日程・担当・予算・タスクを作ります（案Aの日程）"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button disabled={pending} onClick={() => onPick(value ?? list?.[0]?.id)}>
            このテンプレートで作る
          </Button>
        </>
      }
    >
      <TemplateChoices list={list} value={value} onChange={setValue} />
      <Link href="/dashboard/templates" className="mt-3 inline-block text-[12px] text-primary">
        テンプレートの中身を見る・編集する
      </Link>
    </Modal>
  );
}
