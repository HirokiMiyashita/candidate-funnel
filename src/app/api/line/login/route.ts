import { NextResponse, type NextRequest } from "next/server";
import { attributionSchema } from "@/lib/entry/schema";
import { getLpContent } from "@/lib/lp-content/server";
import {
  authorizeUrl,
  LOGIN_COOKIE,
  LOGIN_COOKIE_MAX_AGE,
  lineLoginConfig,
  loginRedirectUri,
  randomToken,
} from "@/server/line/login";

/**
 * LP の「LINE で友だち追加」ボタンの行き先。LP で取った流入元を Cookie に入れて、LINE ログインへ送る。
 * ?attr=<流入元の JSON>&vid=<訪問者 ID>（ボタンを押したときにブラウザで付ける）
 * LINE ログインの設定が無ければ、これまでどおり友だち追加の URL へ。
 */
export async function GET(request: NextRequest) {
  const config = lineLoginConfig();
  if (!config) {
    const { contact } = await getLpContent();
    return NextResponse.redirect(contact.lineUrl);
  }

  const params = request.nextUrl.searchParams;
  let attribution;
  try {
    const parsed = attributionSchema.safeParse(JSON.parse(params.get("attr") ?? "null"));
    attribution = parsed.success ? parsed.data : undefined;
  } catch {
    attribution = undefined;
  }
  const vid = params.get("vid");
  const visitorId = vid && /^[0-9a-f-]{36}$/i.test(vid) ? vid : undefined;

  const state = randomToken();
  const nonce = randomToken();
  const response = NextResponse.redirect(
    authorizeUrl({ channelId: config.channelId, redirectUri: loginRedirectUri(request.nextUrl.origin), state, nonce }),
  );
  response.cookies.set(LOGIN_COOKIE, JSON.stringify({ state, nonce, attribution, visitorId }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/line/login",
    maxAge: LOGIN_COOKIE_MAX_AGE,
  });
  return response;
}
