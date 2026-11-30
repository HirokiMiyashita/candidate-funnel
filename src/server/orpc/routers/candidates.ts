import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { formatCampaign } from "@/lib/entry/campaign";
import { normalizePhone } from "@/lib/entry/schema";
import { parseSavedAnswers } from "@/lib/entry-form/submission";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchBotUserId, lineChatUrl, markLineMessagesAsRead, pushLineMessages } from "@/server/line/api";
import { recordOutgoing } from "@/server/line/messages";
import { authedProcedure } from "../base";

type ApplicationSummaryRow = {
  id: string;
  channel: "lp_form" | "line" | "line_form";
  created_at: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
};

type CandidateRow = {
  id: string;
  full_name: string | null;
  birth_date: string | null;
  phone: string | null;
  prefecture_code: number | null;
  line_user_id: string | null;
  line_linked_at: string | null;
  line_display_name: string | null;
  form_answered_at: string | null;
  status_id: string;
  status_updated_at: string | null;
  awaiting_reply_since: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  referrer: string | null;
  landing_url: string | null;
  attributed_at: string | null;
  last_message_at: string | null;
  created_at: string;
  applications: ApplicationSummaryRow[];
  line_users: { followed: boolean; is_simulator: boolean }[] | null;
};

const CANDIDATE_COLUMNS = `id, full_name, birth_date, phone, prefecture_code, line_user_id, line_linked_at, line_display_name,
  form_answered_at, status_id, status_updated_at, awaiting_reply_since, last_message_at, created_at,
  utm_source, utm_medium, utm_campaign, utm_content, referrer, landing_url, attributed_at`;

const LIST_LIMIT = 300;

function summarizeApplications(apps: ApplicationSummaryRow[]) {
  const sorted = [...apps].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return sorted.map((a) => ({
    id: a.id,
    channel: a.channel,
    createdAt: a.created_at,
    campaign: formatCampaign({ utmSource: a.utm_source, utmMedium: a.utm_medium, utmCampaign: a.utm_campaign }),
  }));
}

/** PostgREST の or 条件で使えない文字を取り除き、ilike のワイルドカードを無効化する */
function sanitizeForIlike(value: string) {
  return value.replace(/[,()"'\\]/g, " ").replace(/[%_]/g, (c) => `\\${c}`).trim();
}

/** LINE Official Account Manager のチャット画面を開く URL（LINE の設定が無ければ null） */
async function chatUrlBuilder() {
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const botUserId = process.env.LINE_BOT_USER_ID || (accessToken ? await fetchBotUserId(accessToken) : null);
  return (lineUserId: string | null) => (botUserId && lineUserId ? lineChatUrl(botUserId, lineUserId) : null);
}

function baseFields(r: CandidateRow, chatUrl: (id: string | null) => string | null) {
  return {
    id: r.id,
    fullName: r.full_name,
    lineDisplayName: r.line_display_name,
    birthDate: r.birth_date,
    phone: r.phone,
    prefectureCode: r.prefecture_code,
    lineLinked: r.line_user_id !== null,
    lineChatUrl: chatUrl(r.line_user_id),
    /** LINE でブロックされている（友だち追加し直すと解除） */
    lineBlocked: (r.line_users ?? []).some((u) => !u.is_simulator && !u.followed),
    formAnsweredAt: r.form_answered_at,
    statusId: r.status_id,
    statusUpdatedAt: r.status_updated_at,
    awaitingReplySince: r.awaiting_reply_since,
    lastMessageAt: r.last_message_at,
    /** 流入元（LINE ログイン経由で LP から来た人・以前の LP のフォームの人。分からなければ null） */
    source: r.attributed_at
      ? {
          campaign: formatCampaign({ utmSource: r.utm_source, utmMedium: r.utm_medium, utmCampaign: r.utm_campaign }),
          utmContent: r.utm_content,
          referrer: r.referrer,
          landingUrl: r.landing_url,
        }
      : null,
    createdAt: r.created_at,
  };
}

/** 管理画面向け: 転職希望者（登録者）の一覧・詳細・ステータス（メンバーのみ） */
export const candidatesRouter = {
  list: authedProcedure
    .input(
      z.object({
        q: z.string().trim().max(100).optional(),
        statusId: z.uuid().optional(),
        form: z.enum(["answered", "unanswered"]).optional(),
        /** 要対応（LINE でメッセージが届いて未対応）の人だけ */
        needsReply: z.boolean().optional(),
        /** LINE でブロックされている人だけ */
        blocked: z.boolean().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      // ブロック中で絞り込むときは line_users を必須の結合にする
      const lineUsers = input.blocked ? "line_users!inner (followed, is_simulator)" : "line_users (followed, is_simulator)";
      let query = context.supabase
        .from("candidates")
        .select(
          `${CANDIDATE_COLUMNS}, ${lineUsers}, applications (id, channel, created_at, utm_source, utm_medium, utm_campaign), candidate_notes (count)`,
        )
        // 要対応の人（古い順）を先頭に、それ以外は新しい順
        .order("awaiting_reply_since", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT);

      if (input.statusId) query = query.eq("status_id", input.statusId);
      if (input.form === "answered") query = query.not("form_answered_at", "is", null);
      if (input.form === "unanswered") query = query.is("form_answered_at", null);
      if (input.needsReply) query = query.not("awaiting_reply_since", "is", null);
      if (input.blocked) query = query.eq("line_users.followed", false).eq("line_users.is_simulator", false);

      if (input.q) {
        const name = sanitizeForIlike(input.q);
        const digits = normalizePhone(input.q);
        const conditions = [
          name && `full_name.ilike.%${name}%`,
          name && `line_display_name.ilike.%${name}%`,
          digits.length >= 3 && `phone.like.%${digits}%`,
        ].filter(Boolean);
        if (conditions.length > 0) query = query.or(conditions.join(","));
      }

      const [{ data, error }, chatUrl, pending] = await Promise.all([
        query,
        chatUrlBuilder(),
        context.supabase
          .from("candidates")
          .select("id", { count: "exact", head: true })
          .not("awaiting_reply_since", "is", null),
      ]);
      if (error) {
        console.error(error);
        throw new ORPCError("INTERNAL_SERVER_ERROR");
      }
      const rows = (data ?? []) as unknown as (CandidateRow & { candidate_notes: { count: number }[] })[];

      return {
        /** 要対応の人数（絞り込みに関係なく全体） */
        needsReplyCount: pending.count ?? 0,
        candidates: rows.map((r) => {
          const apps = summarizeApplications(r.applications ?? []);
          return {
            ...baseFields(r, chatUrl),
            applicationCount: apps.length,
            // メモの件数（一覧と同じ問い合わせで数える）
            noteCount: r.candidate_notes?.[0]?.count ?? 0,
          };
        }),
      };
    }),

  /** 右パネル用: その人の情報・フォームの回答・応募の履歴・メモ */
  detail: authedProcedure.input(z.object({ id: z.uuid() })).handler(async ({ input, context }) => {
    // どれも登録者の ID だけで取れるので、まとめて同時に問い合わせる（DB との往復を 1 回分にする）
    const [{ data, error }, chatUrl, noteRes, memberRes, answerRes] = await Promise.all([
      context.supabase
        .from("candidates")
        .select(
          `${CANDIDATE_COLUMNS}, line_users (followed, is_simulator), applications (id, channel, created_at, utm_source, utm_medium, utm_campaign)`,
        )
        .eq("id", input.id)
        .maybeSingle(),
      chatUrlBuilder(),
      context.supabase
        .from("candidate_notes")
        .select("id, application_id, body, author_id, created_at")
        .eq("candidate_id", input.id)
        .order("created_at", { ascending: false }),
      context.supabase.from("admin_members").select("user_id, email"),
      // 最新のフォームの回答
      context.supabase
        .from("applications")
        .select("id, created_at, updated_at, interview_at_1, interview_at_2, answers")
        .eq("candidate_id", input.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<{
          id: string;
          created_at: string;
          updated_at: string;
          interview_at_1: string | null;
          interview_at_2: string | null;
          answers: unknown;
        }>(),
    ]);
    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    if (!data) throw new ORPCError("NOT_FOUND");
    const c = data as unknown as CandidateRow;
    for (const res of [noteRes, memberRes, answerRes]) if (res.error) console.error(res.error);
    const emails = new Map(
      ((memberRes.data ?? []) as { user_id: string; email: string }[]).map((m) => [m.user_id, m.email]),
    );
    const latest = answerRes.data;

    return {
      ...baseFields(c, chatUrl),
      lineLinkedAt: c.line_linked_at,
      /** LINE のチャネルの設定があるか（無いと返信できない） */
      lineConfigured: Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN),
      latestAnswer: latest
        ? {
            applicationId: latest.id,
            answeredAt: latest.updated_at,
            interviewAt1: latest.interview_at_1,
            interviewAt2: latest.interview_at_2,
            answers: parseSavedAnswers(latest.answers),
          }
        : null,
      applications: summarizeApplications(c.applications ?? []),
      notes: ((noteRes.data ?? []) as {
        id: string;
        application_id: string | null;
        body: string;
        author_id: string | null;
        created_at: string;
      }[]).map((n) => ({
        id: n.id,
        applicationId: n.application_id,
        body: n.body,
        authorEmail: n.author_id ? (emails.get(n.author_id) ?? "退会したメンバー") : "退会したメンバー",
        isMine: n.author_id === context.user.id,
        createdAt: n.created_at,
      })),
    };
  }),

  /** ステータスの変更（変更日時・変更者も記録） */
  updateStatus: authedProcedure
    .input(z.object({ id: z.uuid(), statusId: z.uuid() }))
    .handler(async ({ input, context }) => {
      const { data, error } = await context.supabase
        .from("candidates")
        .update({
          status_id: input.statusId,
          status_updated_at: new Date().toISOString(),
          status_updated_by: context.user.id,
        })
        .eq("id", input.id)
        .select("id, status_id, status_updated_at")
        .maybeSingle<{ id: string; status_id: string; status_updated_at: string }>();
      if (error) {
        console.error(error);
        throw new ORPCError("INTERNAL_SERVER_ERROR");
      }
      if (!data) throw new ORPCError("NOT_FOUND");
      return { id: data.id, statusId: data.status_id, statusUpdatedAt: data.status_updated_at };
    }),

  /** 要対応を解除する（LINE で返信した・対応不要と判断した） */
  markReplied: authedProcedure.input(z.object({ id: z.uuid() })).handler(async ({ input, context }) => {
    const { error } = await context.supabase.from("candidates").update({ awaiting_reply_since: null }).eq("id", input.id);
    if (error) {
      console.error(error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    return { ok: true };
  }),

  /** LINE のトーク（新しい 200 件。古い順に返す） */
  messages: authedProcedure.input(z.object({ id: z.uuid() })).handler(async ({ input, context }) => {
    const [msgRes, memberRes] = await Promise.all([
      context.supabase
        .from("line_messages")
        .select("id, direction, kind, body, read_marked_at, sent_by, created_at")
        .eq("candidate_id", input.id)
        .order("created_at", { ascending: false })
        .limit(MESSAGE_LIMIT),
      context.supabase.from("admin_members").select("user_id, email"),
    ]);
    if (msgRes.error) {
      console.error(msgRes.error);
      throw new ORPCError("INTERNAL_SERVER_ERROR");
    }
    const emails = new Map(
      ((memberRes.data ?? []) as { user_id: string; email: string }[]).map((m) => [m.user_id, m.email]),
    );
    const rows = (msgRes.data ?? []) as {
      id: string;
      direction: "in" | "out";
      kind: string;
      body: string | null;
      read_marked_at: string | null;
      sent_by: string | null;
      created_at: string;
    }[];
    return rows.reverse().map((m) => ({
      id: m.id,
      direction: m.direction,
      kind: m.kind,
      body: m.body,
      readMarkedAt: m.read_marked_at,
      /** 送信: 送ったメンバー（null = 自動送信） */
      sentBy: m.sent_by ? (emails.get(m.sent_by) ?? "退会したメンバー") : null,
      createdAt: m.created_at,
    }));
  }),

  /** 管理画面から LINE で返信する（Push API）。送ったら要対応を外し、届いていたメッセージに既読を付ける */
  sendMessage: authedProcedure
    .input(z.object({ id: z.uuid(), text: z.string().trim().min(1, "メッセージを入力してください").max(5000) }))
    .handler(async ({ input, context }) => {
      const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
      if (!accessToken) throw new ORPCError("PRECONDITION_FAILED", { message: "LINE の設定がされていません" });

      const { data: c, error } = await context.supabase
        .from("candidates")
        .select("id, line_user_id")
        .eq("id", input.id)
        .maybeSingle<{ id: string; line_user_id: string | null }>();
      if (error) {
        console.error(error);
        throw new ORPCError("INTERNAL_SERVER_ERROR");
      }
      if (!c) throw new ORPCError("NOT_FOUND");
      if (!c.line_user_id) throw new ORPCError("PRECONDITION_FAILED", { message: "この人は LINE とつながっていません" });

      const messages = [{ type: "text" as const, text: input.text }];
      if (!(await pushLineMessages(c.line_user_id, messages, accessToken))) {
        throw new ORPCError("BAD_GATEWAY", {
          message: "LINE に送れませんでした（ブロックされている・今月の送信数の上限に達している・LINE の設定が誤っている、などが考えられます）",
        });
      }
      await recordOutgoing(c.line_user_id, messages, context.user.id);
      await context.supabase.from("candidates").update({ awaiting_reply_since: null }).eq("id", c.id);
      await markRead(c.id, accessToken);
      return { ok: true };
    }),

  /** 届いていたメッセージに既読を付ける（トークを開いたとき） */
  markRead: authedProcedure.input(z.object({ id: z.uuid() })).handler(async ({ input }) => {
    const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!accessToken) return { marked: false };
    return { marked: await markRead(input.id, accessToken) };
  }),
};

const MESSAGE_LIMIT = 200;

/**
 * まだ既読を付けていない受信メッセージのうち最新のもののトークンで既読を付ける（それ以前のものもまとめて既読になる）。
 * line_messages の更新はサーバー（シークレットキー）のみ許可しているため、管理者用のクライアントで行う
 */
async function markRead(candidateId: string, accessToken: string) {
  const db = createAdminClient();
  const { data, error } = await db
    .from("line_messages")
    .select("id, mark_as_read_token, created_at")
    .eq("candidate_id", candidateId)
    .eq("direction", "in")
    .is("read_marked_at", null)
    .not("mark_as_read_token", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; mark_as_read_token: string; created_at: string }>();
  if (error) console.error(error);
  if (!data) return false;
  if (!(await markLineMessagesAsRead(data.mark_as_read_token, accessToken))) return false;
  const { error: updateError } = await db
    .from("line_messages")
    .update({ read_marked_at: new Date().toISOString() })
    .eq("candidate_id", candidateId)
    .eq("direction", "in")
    .is("read_marked_at", null)
    .lte("created_at", data.created_at);
  if (updateError) console.error(updateError);
  return true;
}
