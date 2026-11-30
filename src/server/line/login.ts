import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { attributionSchema, type Attribution } from "@/lib/entry/schema";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * LINE ログイン（流入元の記録用）。
 * LP の「LINE で友だち追加」ボタンからログインを経由させ、LINE ユーザー ID と LP の流入元（utm など）を結び付ける。
 * ログインのチャネルは、Messaging API のチャネルと同じプロバイダーの下にあること（違うと LINE ユーザー ID が一致しない）。
 * また「リンクされた LINE 公式アカウント」に公式アカウントを設定すると、ログイン画面で友だち追加も一緒に出せる。
 */

/** ログイン開始から戻るまでの情報を入れておく Cookie */
export const LOGIN_COOKIE = "cf_line_login";
export const LOGIN_COOKIE_MAX_AGE = 10 * 60;

export function lineLoginConfig() {
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  const channelSecret = process.env.LINE_LOGIN_CHANNEL_SECRET;
  return channelId && channelSecret ? { channelId, channelSecret } : null;
}

export const loginCookieSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  attribution: attributionSchema.optional(),
  visitorId: z.uuid().optional(),
});
export type LoginCookie = z.infer<typeof loginCookieSchema>;

/** LINE ログインの戻り先（LINE Developers のログインのチャネルに「コールバック URL」として登録する） */
export function loginRedirectUri(origin: string) {
  return `${process.env.NEXT_PUBLIC_SITE_URL ?? origin}/api/line/login/callback`;
}

export function randomToken() {
  return randomBytes(24).toString("base64url");
}

export function authorizeUrl({
  channelId,
  redirectUri,
  state,
  nonce,
}: {
  channelId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: channelId,
    redirect_uri: redirectUri,
    state,
    scope: "openid profile",
    nonce,
    // 同意画面で公式アカウントの友だち追加も表示する（同意と同じ画面に、チェック済みで表示）
    bot_prompt: "aggressive",
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${params}`;
}

/** 認可コードを ID トークンに交換し、検証して LINE ユーザー ID を返す（失敗したら null） */
export async function lineUserIdFromCode({
  code,
  nonce,
  redirectUri,
  channelId,
  channelSecret,
}: {
  code: string;
  nonce: string;
  redirectUri: string;
  channelId: string;
  channelSecret: string;
}): Promise<string | null> {
  const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: channelId,
      client_secret: channelSecret,
    }),
  });
  if (!tokenRes.ok) {
    console.error("LINE login token failed", tokenRes.status, await tokenRes.text());
    return null;
  }
  const { id_token: idToken } = (await tokenRes.json()) as { id_token?: string };
  if (!idToken) return null;

  // ID トークンの署名・有効期限・nonce は LINE の検証 API で確認する
  const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: idToken, client_id: channelId, nonce }),
  });
  if (!verifyRes.ok) {
    console.error("LINE login verify failed", verifyRes.status, await verifyRes.text());
    return null;
  }
  const { sub } = (await verifyRes.json()) as { sub?: string };
  return sub ?? null;
}

/** 流入元を記録し、登録者がすでにいれば写す（最初の 1 回だけ残す） */
export async function saveLineAttribution(lineUserId: string, a: Attribution | undefined, visitorId: string | undefined) {
  const db = createAdminClient();
  const { error } = await db.from("line_attributions").upsert(
    {
      line_user_id: lineUserId,
      utm_source: a?.utmSource || null,
      utm_medium: a?.utmMedium || null,
      utm_campaign: a?.utmCampaign || null,
      utm_term: a?.utmTerm || null,
      utm_content: a?.utmContent || null,
      gclid: a?.gclid || null,
      fbclid: a?.fbclid || null,
      referrer: a?.referrer || null,
      landing_url: a?.landingUrl || null,
      visitor_id: visitorId ?? null,
    },
    { onConflict: "line_user_id", ignoreDuplicates: true },
  );
  if (error) {
    console.error("save LINE attribution failed", error);
    return;
  }
  const { error: applyError } = await db.rpc("apply_line_attribution", { p_line_user_id: lineUserId });
  if (applyError) console.error(applyError);
}
