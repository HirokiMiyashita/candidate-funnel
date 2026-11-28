import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { IncomingLineMessage, OutMessage } from "./types";

/**
 * LINE のトークの記録（public.line_messages）。管理画面の右パネルで表示する。
 * 記録に失敗しても LINE の返信は止めない（ログだけ残す）。
 */

async function candidateIdOf(lineUserId: string) {
  const { data, error } = await createAdminClient()
    .from("candidates")
    .select("id")
    .eq("line_user_id", lineUserId)
    .maybeSingle<{ id: string }>();
  if (error) console.error(error);
  return data?.id ?? null;
}

/** 表示用の本文（文字以外は種類だけ） */
function incomingBody(m: IncomingLineMessage) {
  return m.type === "text" ? (m.text ?? "").slice(0, 5000) : null;
}

export async function recordIncoming(lineUserId: string, message: IncomingLineMessage) {
  const candidateId = await candidateIdOf(lineUserId);
  if (!candidateId) return;
  const { error } = await createAdminClient()
    .from("line_messages")
    .upsert(
      {
        candidate_id: candidateId,
        line_user_id: lineUserId,
        direction: "in",
        kind: message.type,
        body: incomingBody(message),
        line_message_id: message.id,
        mark_as_read_token: message.markAsReadToken ?? null,
      },
      { onConflict: "line_message_id", ignoreDuplicates: true },
    );
  if (error) console.error("record incoming LINE message failed", error);
}

export async function recordOutgoing(lineUserId: string, messages: OutMessage[], sentBy: string | null = null) {
  if (messages.length === 0) return;
  const candidateId = await candidateIdOf(lineUserId);
  if (!candidateId) return;
  // 同じ時刻だと並び順が崩れるため、1 ミリ秒ずつずらす
  const base = Date.now();
  const { error } = await createAdminClient()
    .from("line_messages")
    .insert(
      messages.map((m, i) => ({
        candidate_id: candidateId,
        line_user_id: lineUserId,
        direction: "out",
        kind: m.type,
        body: (m.type === "text" ? m.text : `${m.title}（${m.buttonLabel}）`).slice(0, 5000),
        sent_by: sentBy,
        created_at: new Date(base + i).toISOString(),
      })),
    );
  if (error) console.error("record outgoing LINE message failed", error);
}

/** ユーザーがメッセージを取り消した */
export async function recordUnsent(messageId: string) {
  const { error } = await createAdminClient()
    .from("line_messages")
    .update({ kind: "unsent", body: null })
    .eq("line_message_id", messageId);
  if (error) console.error(error);
}
