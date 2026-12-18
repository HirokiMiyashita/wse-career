import { ORPCError, os } from "@orpc/server";
import type { Context } from "./context";

/** 認証不要のプロシージャ */
export const publicProcedure = os.$context<Context>();

/** 認証必須のプロシージャ（context.user が使える） */
export const authedProcedure = publicProcedure.use(async ({ context, next }) => {
  const {
    data: { user },
  } = await context.supabase.auth.getUser();

  if (!user) {
    throw new ORPCError("UNAUTHORIZED");
  }

  return next({ context: { user } });
});

/** 従業員だけが使えるプロシージャ（AIの読み取りなど、費用がかかる処理に使う） */
export const employeeProcedure = authedProcedure.use(async ({ context, next }) => {
  const { data } = await context.supabase.from("members").select("kind, status").eq("id", context.user.id).maybeSingle();
  if (data?.kind !== "employee" || data.status === "disabled") {
    throw new ORPCError("FORBIDDEN", { message: "この操作は従業員だけが使えます" });
  }
  return next();
});

/** 管理者だけが使えるプロシージャ（アーティストの削除など、取り消せない操作に使う） */
export const adminProcedure = authedProcedure.use(async ({ context, next }) => {
  const { data } = await context.supabase.from("members").select("kind, status, is_admin").eq("id", context.user.id).maybeSingle();
  if (data?.kind !== "employee" || !data.is_admin || data.status === "disabled") {
    throw new ORPCError("FORBIDDEN", { message: "この操作は管理者だけが使えます" });
  }
  return next();
});
