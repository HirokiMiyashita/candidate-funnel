import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { getSiteOrigin } from "@/server/admin-auth";
import { handleLineInput } from "@/server/line/flow";
import { createLineStore, loadLineSettings } from "@/server/line/store";
import {
  DEFAULT_FORM_PANEL,
  formPanelSchema,
  LINE_TEMPLATE_DEFS,
  parseFormPanel,
  resolveTemplates,
  templateMapSchema,
} from "@/server/line/templates";
import { businessHoursSchema, parseBusinessHours } from "@/lib/business-hours";
import { createAdminClient } from "@/lib/supabase/admin";
import { holidayName, isOpenNow } from "@/server/business-hours";
import { authedProcedure } from "../base";

const flowInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("follow") }),
  z.object({ kind: z.literal("unfollow") }),
  z.object({ kind: z.literal("text"), text: z.string().max(1000) }),
  z.object({ kind: z.literal("form_submitted") }),
]);

/** シミュレーターの会話はメンバーごとに分ける（本物の LINE ユーザー ID とは重ならない形式） */
const simulatorUserId = (userId: string) => `simulator:${userId}`;

async function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? (await getSiteOrigin());
}

/** 管理画面向け: LINE の自動返信の文面・フォームのパネルとシミュレーター（メンバーのみ） */
export const lineRouter = {
  templates: authedProcedure.handler(async ({ context }) => {
    const [templates, panel, hours] = await Promise.all([
      context.supabase.from("line_message_templates").select("key, messages"),
      context.supabase.from("app_settings").select("value").eq("key", "line_form_panel").maybeSingle<{ value: unknown }>(),
      context.supabase.from("app_settings").select("value").eq("key", "business_hours").maybeSingle<{ value: unknown }>(),
    ]);
    if (templates.error || panel.error || hours.error) {
      console.error(templates.error ?? panel.error ?? hours.error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    const businessHours = parseBusinessHours(hours.data?.value);
    return {
      defs: LINE_TEMPLATE_DEFS,
      values: resolveTemplates((templates.data ?? []) as { key: string; messages: unknown }[]),
      panel: parseFormPanel(panel.data?.value),
      defaultPanel: DEFAULT_FORM_PANEL,
      businessHours,
      /** いまの状態（画面に表示する目安。保存済みの営業時間で判定） */
      now: { open: isOpenNow(businessHours), holiday: holidayName() },
      configured: {
        channel: Boolean(process.env.LINE_CHANNEL_SECRET && process.env.LINE_CHANNEL_ACCESS_TOKEN),
        webhookUrl: `${await siteUrl()}/api/line/webhook`,
      },
    };
  }),

  save: authedProcedure
    .input(
      z.object({
        templates: templateMapSchema,
        panel: formPanelSchema.optional(),
        businessHours: businessHoursSchema.optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const rows = Object.entries(input.templates).map(([key, messages]) => ({
        key,
        messages,
        updated_by: context.user.id,
      }));
      if (rows.length > 0) {
        const { error } = await context.supabase.from("line_message_templates").upsert(rows);
        if (error) {
          console.error(error);
          throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "保存できませんでした" });
        }
      }
      if (input.panel) {
        const { error } = await context.supabase
          .from("app_settings")
          .upsert({ key: "line_form_panel", value: input.panel, updated_by: context.user.id });
        if (error) {
          console.error(error);
          throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "保存できませんでした" });
        }
      }
      if (input.businessHours) {
        const { error } = await context.supabase
          .from("app_settings")
          .upsert({ key: "business_hours", value: input.businessHours, updated_by: context.user.id });
        if (error) {
          console.error(error);
          throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "保存できませんでした" });
        }
      }
      return { ok: true };
    }),

  /**
   * シミュレーター: 本番と同じ会話の処理を動かして、返信を返す。
   * 会話の状態は保存するが、登録者の作成・要対応の記録は行わない。templates / panel を渡すと保存前の内容で試せる。
   */
  simulate: authedProcedure
    .input(
      z.object({
        input: flowInputSchema,
        templates: templateMapSchema.optional(),
        panel: formPanelSchema.optional(),
        /** 営業時間内・外のどちらとして試すか（省略時は保存済みの営業時間で判定） */
        businessHours: z.enum(["open", "closed"]).optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      const lineUserId = simulatorUserId(context.user.id);
      const saved = await loadLineSettings();
      const templates = resolveTemplates([
        ...saved.templateRows,
        ...Object.entries(input.templates ?? {}).map(([key, messages]) => ({ key, messages })),
      ]);
      const store = createLineStore(lineUserId, { simulator: true });
      const flowInput =
        input.input.kind === "form_submitted"
          ? { kind: "form_submitted" as const, first: (await store.getUser())?.state !== "answered" }
          : input.input;
      const replies = await handleLineInput(
        {
          store,
          templates,
          panel: input.panel ?? saved.panel,
          siteUrl: await siteUrl(),
          isBusinessHours: input.businessHours ? input.businessHours === "open" : isOpenNow(saved.businessHours),
        },
        flowInput,
      );
      const { data } = await createAdminClient()
        .from("line_users")
        .select("state")
        .eq("line_user_id", lineUserId)
        .maybeSingle<{ state: string }>();
      return { replies, state: data?.state ?? null };
    }),

  /** シミュレーターの会話をリセット */
  resetSimulator: authedProcedure.handler(async ({ context }) => {
    const { error } = await createAdminClient()
      .from("line_users")
      .delete()
      .eq("line_user_id", simulatorUserId(context.user.id))
      .eq("is_simulator", true);
    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    return { ok: true };
  }),
};
