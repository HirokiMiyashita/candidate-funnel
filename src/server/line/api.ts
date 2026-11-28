import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { FlowInput, OutMessage } from "./types";

/** LINE の Webhook の署名（x-line-signature）を確認する */
export function verifyLineSignature(body: string, signature: string | null, channelSecret: string) {
  if (!signature) return false;
  const expected = createHmac("sha256", channelSecret).update(body).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** LINE の Webhook のイベント（使う部分だけ） */
export type LineWebhookEvent = {
  type: string;
  replyToken?: string;
  source?: { type: string; userId?: string };
  message?: { id?: string; type: string; text?: string; markAsReadToken?: string };
  postback?: { data: string };
  unsend?: { messageId: string };
};

/** LINE のイベントをアプリ内部の形に（対象外なら null） */
export function toFlowInput(event: LineWebhookEvent): FlowInput | null {
  switch (event.type) {
    case "follow":
      return { kind: "follow" };
    case "unfollow":
      return { kind: "unfollow" };
    case "message":
      // 文字以外（スタンプ・画像など）も「メッセージが届いた」として扱う
      return {
        kind: "text",
        text: event.message?.type === "text" ? (event.message.text ?? "") : "",
        message: event.message?.id
          ? {
              id: event.message.id,
              type: event.message.type,
              text: event.message.text,
              markAsReadToken: event.message.markAsReadToken,
            }
          : undefined,
      };
    case "postback":
      return event.postback ? { kind: "postback", data: event.postback.data } : null;
    default:
      return null;
  }
}

const MESSAGES_PER_REQUEST = 5;
const TEXT_MAX = 5000;
const ALT_TEXT_MAX = 400;
const LINE_GREEN = "#06C755";

function toLineMessage(m: OutMessage) {
  if (m.type === "text") return { type: "text", text: m.text.slice(0, TEXT_MAX) };

  const action = { type: "uri", label: m.buttonLabel.slice(0, 40), uri: m.uri };
  return {
    type: "flex",
    altText: m.altText.slice(0, ALT_TEXT_MAX),
    contents: {
      type: "bubble",
      ...(m.imageUrl && {
        hero: {
          type: "image",
          url: m.imageUrl,
          size: "full",
          aspectRatio: "20:13",
          aspectMode: "cover",
          action,
        },
      }),
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          { type: "text", text: m.title, weight: "bold", size: "lg", wrap: true },
          ...(m.body ? [{ type: "text", text: m.body, size: "sm", color: "#555555", wrap: true }] : []),
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [{ type: "button", style: "primary", color: LINE_GREEN, action }],
      },
    },
  };
}

/** アプリ内部のメッセージを LINE の API の形式に */
export function toLineMessages(messages: OutMessage[]) {
  return messages.slice(0, MESSAGES_PER_REQUEST).map(toLineMessage);
}

async function callLine(path: string, accessToken: string, body: unknown) {
  const res = await fetch(`https://api.line.me${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) console.error(`LINE ${path} failed`, res.status, await res.text());
  return res.ok;
}

/** 返信（Reply API。無料で送れる）。送れたら true */
export async function replyLineMessages(replyToken: string, messages: OutMessage[], accessToken: string) {
  if (messages.length === 0) return false;
  return callLine("/v2/bot/message/reply", accessToken, { replyToken, messages: toLineMessages(messages) });
}

/** こちらから送る（Push API。月の無料メッセージ数に含まれる）。送れたら true */
export async function pushLineMessages(to: string, messages: OutMessage[], accessToken: string) {
  if (messages.length === 0) return false;
  return callLine("/v2/bot/message/push", accessToken, { to, messages: toLineMessages(messages) });
}

/**
 * ユーザーのメッセージに既読を付ける（そのメッセージ以前のものもまとめて既読になる）。
 * LINE Official Account Manager の応答設定で「チャット」がオンのときだけ使える（オフなら自動で既読になる）
 */
export async function markLineMessagesAsRead(markAsReadToken: string, accessToken: string) {
  return callLine("/v2/bot/chat/markAsRead", accessToken, { markAsReadToken });
}

/** LINE のプロフィール（表示名）。取れなければ null */
export async function fetchLineProfile(userId: string, accessToken: string): Promise<{ displayName: string } | null> {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { displayName?: string };
    return data.displayName ? { displayName: data.displayName } : null;
  } catch {
    return null;
  }
}

let botUserIdCache: string | null = null;

/** この公式アカウント（ボット）のユーザー ID。LINE Official Account Manager のチャット画面の URL に使う */
export async function fetchBotUserId(accessToken: string): Promise<string | null> {
  if (botUserIdCache) return botUserIdCache;
  try {
    const res = await fetch("https://api.line.me/v2/bot/info", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      console.error("LINE bot info failed", res.status, await res.text());
      return null;
    }
    const data = (await res.json()) as { userId?: string };
    botUserIdCache = data.userId ?? null;
    return botUserIdCache;
  } catch (e) {
    console.error("LINE bot info failed", e);
    return null;
  }
}

/** LINE Official Account Manager で、その人とのチャットを開く URL */
export function lineChatUrl(botUserId: string, lineUserId: string) {
  return `https://chat.line.biz/${botUserId}/chat/${lineUserId}`;
}
