import { ORPCError, os } from "@orpc/server";
import { getAdminSession } from "@/server/admin-auth";
import type { Context } from "./context";

/** 認証不要のプロシージャ */
export const publicProcedure = os.$context<Context>();

/**
 * 管理画面のメンバー専用のプロシージャ（context.user が使える）。
 * ログインしていても、メンバー（admin_members）でなければ拒否する。
 */
export const authedProcedure = publicProcedure.use(async ({ next }) => {
  // Server Component から呼ぶときは、同じページ表示の中で確認済みの結果を使い回す
  const { user, isMember } = await getAdminSession();
  if (!user) {
    throw new ORPCError("UNAUTHORIZED");
  }
  if (!isMember) {
    throw new ORPCError("FORBIDDEN");
  }

  return next({ context: { user } });
});
