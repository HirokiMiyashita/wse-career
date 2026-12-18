import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { addDays, today } from "@/lib/domain/calc";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBenchmarks, getDeal, getScopeTemplate, saveScopeTemplate, insertApproval, listDeals, listKnowledge, listSongs, newId, removeSong, saveBenchmarks, saveDeal, saveSong } from "@/server/repo";
import { authedProcedure, employeeProcedure } from "../base";

const rights = z.enum(["ok", "ng", "na"]);
const songSchema = z.object({
  id: z.string().optional(),
  projectId: z.string().nullable().optional(),
  no: z.string(),
  title: z.string().min(1, "曲名を入れてください"),
  beat: z.string(),
  stage: z.number().int().min(0).max(5),
  rights: z.tuple([rights, rights, rights, rights]),
  memo: z.string(),
});

async function requireAdmin(sb: SupabaseClient, userId: string) {
  const { data } = await sb.from("members").select("is_admin, status").eq("id", userId).maybeSingle();
  if (!data?.is_admin || data.status === "disabled") throw new ORPCError("FORBIDDEN", { message: "管理者だけが変更できます" });
}

/** 案件の段階：問い合わせ → 一次評価 → 交渉 → 受諾判断 → 実施 → 事後確認 */
const ACCEPT_STAGE = 3;

/** 楽曲・案件・ナレッジ・社内の目安 */
export const libraryRouter = {
  songs: authedProcedure
    .input(z.object({ artistId: z.string().optional(), projectId: z.string().optional() }))
    .handler(({ input, context }) => listSongs(context.supabase, input)),

  saveSong: authedProcedure.input(z.object({ artistId: z.string(), song: songSchema })).handler(async ({ input, context }) => {
    await saveSong(context.supabase, input.artistId, { ...input.song, projectId: input.song.projectId ?? null });
    return { ok: true };
  }),

  removeSong: authedProcedure.input(z.object({ id: z.string() })).handler(async ({ input, context }) => {
    await removeSong(context.supabase, input.id);
    return { ok: true };
  }),

  deals: authedProcedure.input(z.object({ artistId: z.string().optional() })).handler(({ input, context }) => listDeals(context.supabase, input.artistId)),

  /** 案件を受け付ける・編集する */
  saveDeal: authedProcedure
    .input(z.object({ id: z.string().optional(), artistId: z.string(), title: z.string().min(1), date: z.string(), fee: z.string(), next: z.string(), sensitive: z.boolean() }))
    .handler(async ({ input, context }) => {
      const current = input.id ? await getDeal(context.supabase, input.id) : null;
      await saveDeal(context.supabase, { id: input.id ?? newId("D"), artistId: input.artistId, title: input.title, date: input.date, fee: input.fee, next: input.next, sensitive: input.sensitive, stage: current?.stage ?? 0 });
      return { ok: true };
    }),

  /** 案件の段階を進める。本人と協議する案件が「受諾判断」に来たら、本人＋WSの判断待ちに上げる（承認で「実施」へ） */
  setDealStage: authedProcedure.input(z.object({ id: z.string(), stage: z.number().int().min(0).max(5) })).handler(async ({ input, context }) => {
    const sb = context.supabase;
    const d = await getDeal(sb, input.id);
    if (d.sensitive && input.stage > ACCEPT_STAGE && d.stage <= ACCEPT_STAGE) {
      const { data: open } = await sb.from("approvals").select("ws, artist").eq("kind", "deal").eq("ref", d.id);
      if (!open?.some((a) => a.ws && a.artist)) throw new ORPCError("BAD_REQUEST", { message: "本人と協議する案件です。受諾は「判断待ち」で本人＋WSの承認がそろってから進めます" });
    }
    await saveDeal(sb, { ...d, stage: input.stage });
    let approval = false;
    if (d.sensitive && input.stage === ACCEPT_STAGE) {
      const { data: open } = await sb.from("approvals").select("id").eq("kind", "deal").eq("ref", d.id).limit(1);
      if (!open?.length) {
        await insertApproval(sb, { id: newId("A"), kind: "deal", projectId: null, artistId: d.artistId, ref: d.id, title: `案件の受諾：${d.title}`, reason: `条件：${d.fee}。表現の制約や競合条項があるため本人と協議`, due: addDays(today(), 5), ws: false, artist: false });
        approval = true;
      }
    }
    return { approval };
  }),

  knowledge: authedProcedure.handler(({ context }) => listKnowledge(context.supabase)),

  benchmarks: authedProcedure.handler(({ context }) => getBenchmarks(context.supabase)),

  saveBenchmarks: authedProcedure
    .input(z.object({ announceWeeksMin: z.number(), announceWeeksMax: z.number(), convMin: z.number(), convMax: z.number(), merchRateMin: z.number(), merchRateMax: z.number(), note: z.string() }))
    .handler(async ({ input, context }) => {
      await requireAdmin(context.supabase, context.user.id);
      await saveBenchmarks(context.supabase, input);
      return { ok: true };
    }),

  /** 業務範囲のひな形（新しいアーティストの初期値） */
  scopeTemplate: employeeProcedure.handler(({ context }) => getScopeTemplate(context.supabase)),

  /** 業務範囲のひな形を上書きする（管理者のみ） */
  saveScopeTemplate: authedProcedure
    .input(
      z.object({
        items: z
          .array(z.object({ name: z.string().trim().min(1, "項目名が空の行があります").max(60), level: z.enum(["提供", "個別協議", "担当外"]) }))
          .min(1, "項目を1つ以上入れてください")
          .max(100)
          .refine((xs) => new Set(xs.map((x) => x.name)).size === xs.length, "同じ名前の項目があります"),
      }),
    )
    .handler(async ({ input, context }) => {
      await requireAdmin(context.supabase, context.user.id);
      await saveScopeTemplate(context.supabase, input.items);
      return { ok: true };
    }),
};
