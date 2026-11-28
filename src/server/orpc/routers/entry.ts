import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { interviewDateRange } from "@/lib/entry/constants";
import { splitJst } from "@/lib/entry/datetime";
import { entryFormConfigSchema, parseEntryFormConfig, type EntryFormConfig } from "@/lib/entry-form/config";
import {
  parseSavedAnswers,
  submissionInputSchema,
  validateSubmission,
  type EntryFormInitial,
} from "@/lib/entry-form/submission";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashEditToken } from "@/server/entry/token";
import { pushLineMessages } from "@/server/line/api";
import { handleLineInput } from "@/server/line/flow";
import { recordOutgoing } from "@/server/line/messages";
import { createLineStore, loadLineSettings } from "@/server/line/store";
import { getSiteOrigin } from "@/server/admin-auth";
import { isOpenNow } from "@/server/business-hours";
import { authedProcedure, publicProcedure } from "../base";

async function loadConfig(): Promise<EntryFormConfig> {
  const { data, error } = await createAdminClient()
    .from("app_settings")
    .select("value")
    .eq("key", "entry_form")
    .maybeSingle<{ value: unknown }>();
  if (error) console.error(error);
  return parseEntryFormConfig(data?.value);
}

/** トークンから LINE の人を探す（期限切れは無効。シミュレーターはトークンを発行しない） */
async function findLineUserByToken(token: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("line_form_tokens")
    .select("line_user_id, expires_at")
    .eq("token_hash", hashEditToken(token))
    .maybeSingle<{ line_user_id: string; expires_at: string }>();
  if (error) console.error(error);
  if (!data || new Date(data.expires_at) <= new Date()) return null;
  return data.line_user_id;
}

/** 選べる範囲内の日時だけ復元する（過ぎた日時は選び直してもらう） */
function restoreSlot(iso: string | null) {
  if (!iso) return { date: "", time: "" };
  const slot = splitJst(iso);
  const { min, max } = interviewDateRange();
  return slot.date >= min && slot.date <= max ? slot : { date: "", time: "" };
}

async function loadInitial(lineUserId: string): Promise<EntryFormInitial | null> {
  const { data, error } = await createAdminClient()
    .from("candidates")
    .select(
      `full_name, birth_date, phone, prefecture_code, form_answered_at,
       applications (channel, created_at, interview_at_1, interview_at_2, answers)`,
    )
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (error) console.error(error);
  if (!data) return null;
  const c = data as unknown as {
    full_name: string | null;
    birth_date: string | null;
    phone: string | null;
    prefecture_code: number | null;
    form_answered_at: string | null;
    applications: {
      channel: string;
      created_at: string;
      interview_at_1: string | null;
      interview_at_2: string | null;
      answers: unknown;
    }[];
  };
  if (!c.form_answered_at) return null;
  const app = c.applications
    .filter((a) => a.channel === "line_form")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return {
    fullName: c.full_name ?? "",
    birthDate: c.birth_date ?? "",
    phone: c.phone ?? "",
    prefectureCode: c.prefecture_code ?? 0,
    interview1: restoreSlot(app?.interview_at_1 ?? null),
    interview2: restoreSlot(app?.interview_at_2 ?? null),
    answers: Object.fromEntries(parseSavedAnswers(app?.answers).map((a) => [a.id, a.value])),
  };
}

/**
 * LINE から開くフォーム（未ログインの転職希望者向け）。
 * LINE で送ったリンクのトークンで「どの LINE の人の回答か」を判断する。
 */
export const entryRouter = {
  /** フォームの項目と、前回の回答 */
  form: publicProcedure.input(z.object({ token: z.string().max(200).optional() })).handler(async ({ input }) => {
    const config = await loadConfig();
    if (!input.token) return { status: "missing" as const, config, initial: null };
    const lineUserId = await findLineUserByToken(input.token);
    if (!lineUserId) return { status: "invalid" as const, config, initial: null };
    return { status: "ok" as const, config, initial: await loadInitial(lineUserId) };
  }),

  /** 回答の保存（2 回目以降は前回の回答を上書き） */
  submit: publicProcedure.input(submissionInputSchema).handler(async ({ input }) => {
    // ボット対策: ダミー項目に値があれば保存せず成功を装う
    if (input.website) return { status: "created" as const };

    const config = await loadConfig();
    const result = validateSubmission(config, input);
    if (!result.ok) {
      throw new ORPCError("BAD_REQUEST", { message: "入力内容を確認してください", data: { errors: result.errors } });
    }
    const d = result.data;

    const { data, error } = await createAdminClient()
      .rpc("submit_line_form", {
        p_token_hash: hashEditToken(input.token),
        p_full_name: d.fullName,
        p_birth_date: d.birthDate,
        p_phone: d.phone,
        p_prefecture_code: d.prefectureCode,
        p_interview_at_1: d.interviewAt1,
        p_interview_at_2: d.interviewAt2,
        p_answers: d.answers,
      })
      .single<{ result: "created" | "updated" | "invalid_token"; line_user_id: string | null }>();

    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    if (data.result === "invalid_token" || !data.line_user_id) {
      throw new ORPCError("FORBIDDEN", {
        message: "このリンクは有効期限が切れています。LINE で何かメッセージを送ると、新しいリンクをお送りします。",
      });
    }

    // 初めての回答なら LINE でお礼を送る（失敗しても回答は保存済み）
    const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    try {
      const { templates, panel, businessHours } = await loadLineSettings();
      const messages = await handleLineInput(
        {
          store: createLineStore(data.line_user_id, { accessToken }),
          templates,
          panel,
          siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? (await getSiteOrigin()),
          isBusinessHours: isOpenNow(businessHours),
        },
        { kind: "form_submitted", first: data.result === "created" },
      );
      if (accessToken && (await pushLineMessages(data.line_user_id, messages, accessToken))) {
        await recordOutgoing(data.line_user_id, messages);
      }
    } catch (e) {
      console.error("LINE push after form failed", e);
    }

    return { status: data.result };
  }),

  /** 管理画面: フォームの項目の設定 */
  config: authedProcedure.handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("app_settings")
      .select("value")
      .eq("key", "entry_form")
      .maybeSingle<{ value: unknown }>();
    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    return parseEntryFormConfig(data?.value);
  }),

  updateConfig: authedProcedure.input(entryFormConfigSchema).handler(async ({ input, context }) => {
    const { error } = await context.supabase
      .from("app_settings")
      .upsert({ key: "entry_form", value: input, updated_by: context.user.id });
    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "保存できませんでした" });
    }
    return input;
  }),
};
