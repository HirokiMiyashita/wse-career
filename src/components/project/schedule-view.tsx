"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { Project } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Gantt } from "./gantt";
import { TaskSheet, type Assignee } from "./task-board";

/** スケジュール：棒をクリックすると、画面はスケジュールのまま右にタスクの詳細を開く */
export function ScheduleView({ project, artistName, assignees, now, initialTask }: { project: Project; artistName: string; assignees: Assignee[]; now: string; initialTask: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [openId, setOpenId] = useState<string | null>(initialTask);
  const task = project.tasks.find((t) => t.id === openId) ?? null;

  function open(id: string | null) {
    setOpenId(id);
    router.replace(id ? `${pathname}?task=${id}` : pathname, { scroll: false });
  }

  return (
    <>
      {/* 右ペインを開いている間は、ガントがペインの下に隠れないよう幅を詰める */}
      <div className={cn("transition-[padding] duration-200", task && "lg:pr-[496px]")}>
        <Gantt project={project} now={now} onOpenTask={open} selectedId={openId} />
      </div>
      <TaskSheet project={project} artistName={artistName} assignees={assignees} now={now} task={task} onOpen={open} modal={false} />
    </>
  );
}
