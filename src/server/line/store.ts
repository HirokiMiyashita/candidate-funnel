import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadBusinessHours } from "@/server/business-hours";
import { generateEditToken, hashEditToken } from "@/server/entry/token";
import { fetchLineProfile } from "./api";
import { recordIncoming } from "./messages";
import type { LineStore, LineUserState } from "./flow";
import { parseFormPanel, resolveTemplates } from "./templates";
import type { LineState } from "./types";

/** フォームのリンクの有効期間（1 年。何度でも開ける。フォームは 1 人につき 1 回しか送らないため長めにする） */
const FORM_TOKEN_TTL_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * DB への読み書き。
 * simulator = true のときは管理画面のシミュレーター用: 会話の状態は保存するが、
 * 登録者の作成・要対応の記録・フォームのリンクの発行は行わない。
 */
export function createLineStore(
  lineUserId: string,
  { simulator = false, accessToken }: { simulator?: boolean; accessToken?: string } = {},
): LineStore {
  const db = createAdminClient();

  return {
    async getUser() {
      const { data, error } = await db
        .from("line_users")
        .select("state, followed, form_sent_at")
        .eq("line_user_id", lineUserId)
        .maybeSingle<{ state: LineState; followed: boolean; form_sent_at: string | null }>();
      if (error) throw error;
      return data ? { state: data.state, followed: data.followed, formSentAt: data.form_sent_at } : null;
    },

    async saveUser(user: LineUserState) {
      const { error } = await db.from("line_users").upsert({
        line_user_id: lineUserId,
        is_simulator: simulator,
        state: user.state,
        followed: user.followed,
        form_sent_at: user.formSentAt,
        last_event_at: new Date().toISOString(),
      });
      if (error) throw error;
    },

    async ensureCandidate({ refreshProfile }) {
      if (simulator) return;
      // line_form_tokens などが line_users を参照するため、先に行を用意する
      const { error: userError } = await db
        .from("line_users")
        .upsert({ line_user_id: lineUserId }, { onConflict: "line_user_id", ignoreDuplicates: true });
      if (userError) throw userError;

      const { data: existing, error } = await db
        .from("candidates")
        .select("id")
        .eq("line_user_id", lineUserId)
        .maybeSingle<{ id: string }>();
      if (error) throw error;
      // 表示名の取得は友だち追加のとき（と登録者を新しく作るとき）だけ。メッセージのたびには取りに行かない
      const profile =
        accessToken && (refreshProfile || !existing) ? await fetchLineProfile(lineUserId, accessToken) : null;

      let candidateId = existing?.id;
      if (candidateId) {
        if (profile) {
          const { error: updateError } = await db
            .from("candidates")
            .update({ line_display_name: profile.displayName })
            .eq("id", candidateId);
          if (updateError) console.error(updateError);
        }
      } else {
        const { data: created, error: insertError } = await db
          .from("candidates")
          .insert({
            line_user_id: lineUserId,
            line_linked_at: new Date().toISOString(),
            line_display_name: profile?.displayName ?? null,
          })
          .select("id")
          .single<{ id: string }>();
        if (insertError) throw insertError;
        candidateId = created.id;
        // LINE ログイン（LP のボタン）で先に記録した流入元があれば写す
        const { error: attrError } = await db.rpc("apply_line_attribution", { p_line_user_id: lineUserId });
        if (attrError) console.error(attrError);
      }
      const { error: linkError } = await db
        .from("line_users")
        .update({ candidate_id: candidateId })
        .eq("line_user_id", lineUserId);
      if (linkError) console.error(linkError);
    },

    async recordIncomingMessage(message) {
      if (simulator) return;
      if (message) await recordIncoming(lineUserId, message);
      const now = new Date().toISOString();
      const [pending, last] = await Promise.all([
        db.from("candidates").update({ awaiting_reply_since: now }).eq("line_user_id", lineUserId).is("awaiting_reply_since", null),
        db.from("candidates").update({ last_message_at: now }).eq("line_user_id", lineUserId),
      ]);
      if (pending.error) console.error(pending.error);
      if (last.error) console.error(last.error);
    },

    async createFormToken() {
      if (simulator) return "simulator";
      const token = generateEditToken();
      const { error } = await db.from("line_form_tokens").insert({
        token_hash: hashEditToken(token),
        line_user_id: lineUserId,
        expires_at: new Date(Date.now() + FORM_TOKEN_TTL_MS).toISOString(),
      });
      if (error) throw error;
      return token;
    },
  };
}

/** 自動返信の文面・フォームのパネル・営業時間（DB の内容と初期値をまとめたもの） */
export async function loadLineSettings() {
  const db = createAdminClient();
  const [templates, panel, businessHours] = await Promise.all([
    db.from("line_message_templates").select("key, messages"),
    db.from("app_settings").select("value").eq("key", "line_form_panel").maybeSingle<{ value: unknown }>(),
    loadBusinessHours(),
  ]);
  if (templates.error) console.error(templates.error);
  if (panel.error) console.error(panel.error);
  return {
    templateRows: (templates.data ?? []) as { key: string; messages: unknown }[],
    templates: resolveTemplates((templates.data ?? []) as { key: string; messages: unknown }[]),
    panel: parseFormPanel(panel.data?.value),
    businessHours,
  };
}
