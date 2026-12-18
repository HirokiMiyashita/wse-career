import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { getTemplate, listTemplates } from "@/server/repo";
import { authedProcedure } from "../base";

const anchor = z.enum(["start", "approve", "single", "firstSingle", "lastSingle", "release", "announce", "show", "shoot"]);
const condition = z.enum(["always", "release", "multiSong", "soloSingle", "eachSingle", "mv", "live", "liveOnly"]);
const taskSchema = z.object({
  key: z.string().min(1),
  ws: z.enum(["plan", "audio", "visual", "dist", "promo", "live"]),
  title: z.string().min(1, "タスク名を入れてください"),
  when: condition,
  start: z.object({ anchor, offset: z.number().int() }),
  due: z.object({ anchor, offset: z.number().int() }),
  exec: z.string(),
  approver: z.string(),
  trigger: z.string(),
  doneWhen: z.string(),
  affects: z.string(),
  onChange: z.string(),
  note: z.string().optional(),
  lever: z.enum(["single", "mv", "pr", "feat", "ticket", "show", "merch"]).nullable().optional(),
  group: z.string().optional(),
  scope: z.literal("個別協議").optional(),
  deps: z.array(z.string()),
  milestone: z.enum(["approve", "single", "lastSingle", "release", "announce", "show"]).optional(),
  fixed: z.boolean().optional(),
  goal: z.enum(["listeners", "live", "money"]).optional(),
});
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "色は #RRGGBB で指定してください");
const colorsSchema = z.object({ plan: hexColor, audio: hexColor, visual: hexColor, dist: hexColor, promo: hexColor, live: hexColor }).partial();
const budgetSchema = z.object({
  key: z.string().min(1),
  category: z.string().min(1, "費目を入れてください"),
  item: z.string().min(1, "項目を入れてください"),
  when: condition,
  amount: z.number().nullable(),
  per: z.enum(["fixed", "song", "capacity", "mv"]),
});

async function requireAdmin(ctx: { supabase: import("@supabase/supabase-js").SupabaseClient; user: { id: string } }) {
  const { data } = await ctx.supabase.from("members").select("is_admin, status").eq("id", ctx.user.id).maybeSingle();
  if (!data?.is_admin || data.status === "disabled") throw new ORPCError("FORBIDDEN", { message: "テンプレートを編集できるのは管理者だけです" });
}

/** 計画テンプレート（一覧・取得は従業員、作成・編集・削除は管理者） */
export const templatesRouter = {
  list: authedProcedure.handler(({ context }) => listTemplates(context.supabase)),

  get: authedProcedure.input(z.object({ id: z.string() })).handler(({ input, context }) => getTemplate(context.supabase, input.id)),

  save: authedProcedure
    .input(z.object({ id: z.string().optional(), name: z.string().min(1, "名前を入れてください"), description: z.string(), tasks: z.array(taskSchema), budget: z.array(budgetSchema), colors: colorsSchema.default({}) }))
    .handler(async ({ input, context }) => {
      await requireAdmin(context);
      const keys = new Set(input.tasks.map((t) => t.key));
      if (keys.size !== input.tasks.length) throw new ORPCError("BAD_REQUEST", { message: "タスクのキーが重複しています" });
      const row = { name: input.name, description: input.description, tasks: input.tasks.map((t) => ({ ...t, deps: t.deps.filter((d) => keys.has(d) && d !== t.key) })), budget: input.budget, colors: input.colors, updated_at: new Date().toISOString() };
      if (input.id) {
        const { error } = await context.supabase.from("plan_templates").update(row).eq("id", input.id);
        if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `保存できませんでした：${error.message}` });
        return { id: input.id };
      }
      const { data, error } = await context.supabase.from("plan_templates").insert({ ...row, created_by: context.user.id }).select("id").single();
      if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `作成できませんでした：${error.message}` });
      return { id: data.id as string };
    }),

  /** 複製して新しいテンプレートを作る */
  duplicate: authedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
    await requireAdmin(context);
    const t = await getTemplate(context.supabase, input.id === "standard" ? null : input.id);
    const { data, error } = await context.supabase
      .from("plan_templates")
      .insert({ name: `${t.name}のコピー`, description: t.description, tasks: t.tasks, budget: t.budget, colors: t.colors, created_by: context.user.id })
      .select("id")
      .single();
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `複製できませんでした：${error.message}` });
    return { id: data.id as string };
  }),

  /** 既定にする（計画を作るときに最初から選ばれ、AIの案にも使われる） */
  setDefault: authedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
    await requireAdmin(context);
    await context.supabase.from("plan_templates").update({ is_default: false }).eq("is_default", true);
    const { error } = await context.supabase.from("plan_templates").update({ is_default: true }).eq("id", input.id);
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `既定にできませんでした：${error.message}` });
    return { ok: true };
  }),

  remove: authedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
    await requireAdmin(context);
    const { data, error } = await context.supabase.from("plan_templates").delete().eq("id", input.id).select("id");
    if (error) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `削除できませんでした：${error.message}` });
    if (!data?.length) throw new ORPCError("BAD_REQUEST", { message: "既定のテンプレートは削除できません。先に別のテンプレートを既定にしてください" });
    return { ok: true };
  }),
};
