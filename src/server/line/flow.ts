import { renderTemplate, type TemplateMap } from "./templates";
import type { FlowInput, FormPanel, IncomingLineMessage, LineState, OutMessage } from "./types";

/**
 * LINE の会話の流れ:
 *   友だち追加 → 登録者を作る（フォーム未回答）→ あいさつ＋フォームのパネル（フォームは 1 人につき 1 回だけ）
 *              （フォームを送ったことのある人がブロック解除・追加し直した場合は、パネルなしの文面）
 *   ブロック → line_users.followed = false（管理画面で「ブロック中」と表示）
 *   メッセージ → 「要対応」にする → 営業時間外だけ自動返信（フォームは送らない）
 *   フォームの回答 → 回答済みにする → お礼のメッセージ（プッシュ）
 */

/** 会話の状態（DB の line_users の 1 行に対応） */
export type LineUserState = {
  state: LineState;
  followed: boolean;
  /** フォームのパネルを送った日時（ISO 文字列）。送るのは 1 人につき 1 回だけ */
  formSentAt: string | null;
};

/** DB への読み書き（本番とシミュレーターで差し替える） */
export interface LineStore {
  getUser(): Promise<LineUserState | null>;
  saveUser(user: LineUserState): Promise<void>;
  /** この LINE の登録者が無ければ作る。refreshProfile なら LINE の表示名を取り直す */
  ensureCandidate(options: { refreshProfile: boolean }): Promise<void>;
  /** メッセージが届いた: トークに記録し、登録者を「要対応」にする */
  recordIncomingMessage(message?: IncomingLineMessage): Promise<void>;
  /** フォームのリンク用のトークンを作る */
  createFormToken(): Promise<string>;
}

export type FlowContext = {
  store: LineStore;
  templates: TemplateMap;
  panel: FormPanel;
  /** フォームのリンクに使うサイトの URL */
  siteUrl: string;
  /** いまが営業時間内か（営業時間内は回答済みの人へ自動返信しない） */
  isBusinessHours: boolean;
};

function texts(ctx: FlowContext, key: string): OutMessage[] {
  return renderTemplate(ctx.templates, key).map((text) => ({ type: "text", text }));
}

async function formPanel(ctx: FlowContext, user: LineUserState): Promise<OutMessage> {
  const token = await ctx.store.createFormToken();
  user.formSentAt = new Date().toISOString();
  return { type: "form_panel", ...ctx.panel, uri: `${ctx.siteUrl}/form?t=${encodeURIComponent(token)}` };
}

/**
 * LINE から届いた出来事を処理し、返信（プッシュ）するメッセージを返す。
 * 状態の更新は ctx.store を通して行う。
 */
export async function handleLineInput(ctx: FlowContext, input: FlowInput): Promise<OutMessage[]> {
  const user: LineUserState = (await ctx.store.getUser()) ?? {
    state: "awaiting_form",
    followed: true,
    formSentAt: null,
  };
  const replies = await decide(ctx, user, input);
  await ctx.store.saveUser(user);
  return replies;
}

async function decide(ctx: FlowContext, user: LineUserState, input: FlowInput): Promise<OutMessage[]> {
  switch (input.kind) {
    case "unfollow":
      user.followed = false;
      return [];

    case "follow":
      user.followed = true;
      await ctx.store.ensureCandidate({ refreshProfile: true });
      // ブロック解除・追加し直しでも同じ LINE ユーザー ID で届く。フォームを送ったことがある人・回答済みの人には送らない
      if (user.state === "answered" || user.formSentAt) return texts(ctx, "refollow_answered");
      return [...texts(ctx, "follow"), await formPanel(ctx, user)];

    case "form_submitted":
      user.state = "answered";
      return input.first ? texts(ctx, "form_completed") : [];

    case "text":
    case "postback": {
      // 友だち追加のイベントを受け取る前からの人でも登録者を用意しておく
      await ctx.store.ensureCandidate({ refreshProfile: false });
      await ctx.store.recordIncomingMessage(input.kind === "text" ? input.message : undefined);
      // フォームは送らない（友だち追加のときの 1 回だけ）。営業時間内は担当者が返信するので自動返信しない。営業時間外だけ自動返信
      return ctx.isBusinessHours ? [] : texts(ctx, "after_hours_message");
    }
  }
}
