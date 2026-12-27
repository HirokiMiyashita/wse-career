import { today } from "@/lib/domain/calc";
import { getProjectOr404 } from "@/server/queries";
import { listAssignees } from "@/server/members";
import { laneColorsFor } from "@/server/repo";
import { createClient } from "@/lib/supabase/server";
import { NoPlan } from "@/components/project/no-plan";
import { ScheduleView } from "@/components/project/schedule-view";

export default async function SchedulePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ task?: string }> }) {
  const [{ id }, { task }] = await Promise.all([params, searchParams]);
  const [{ project, artist }, assignees] = await Promise.all([getProjectOr404(id), listAssignees()]);
  if (!project.tasks.length) return <NoPlan projectId={project.id} />;
  const colors = await laneColorsFor(await createClient(), project.templateId);
  return <ScheduleView project={project} artistName={artist.name} scope={artist.plan.scope} assignees={assignees} now={today()} initialTask={task ?? null} colors={colors} />;
}
