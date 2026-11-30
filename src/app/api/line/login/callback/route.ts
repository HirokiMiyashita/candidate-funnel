import { NextResponse, type NextRequest } from "next/server";
import { getLpContent } from "@/lib/lp-content/server";
import {
  LOGIN_COOKIE,
  lineLoginConfig,
  lineUserIdFromCode,
  loginCookieSchema,
  loginRedirectUri,
  saveLineAttribution,
} from "@/server/line/login";

/**
 * LINE ログインの戻り先。LINE ユーザー ID と流入元を結び付けて保存し、公式アカウント（友だち追加の URL）へ送る。
 * ログインを断った・失敗した場合も、友だち追加はできるよう同じ URL へ送る（流入元だけ記録されない）
 */
export async function GET(request: NextRequest) {
  const { contact } = await getLpContent();
  const response = NextResponse.redirect(contact.lineUrl);
  response.cookies.delete({ name: LOGIN_COOKIE, path: "/api/line/login" });

  const config = lineLoginConfig();
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  if (!config || !code) return response;

  let saved;
  try {
    saved = loginCookieSchema.safeParse(JSON.parse(request.cookies.get(LOGIN_COOKIE)?.value ?? "null"));
  } catch {
    return response;
  }
  // state が一致しない（Cookie が無い・別のログインの戻り）場合は記録しない
  if (!saved.success || saved.data.state !== params.get("state")) return response;

  try {
    const lineUserId = await lineUserIdFromCode({
      code,
      nonce: saved.data.nonce,
      redirectUri: loginRedirectUri(request.nextUrl.origin),
      channelId: config.channelId,
      channelSecret: config.channelSecret,
    });
    if (lineUserId) await saveLineAttribution(lineUserId, saved.data.attribution, saved.data.visitorId);
  } catch (e) {
    console.error("LINE login callback failed", e);
  }
  return response;
}
