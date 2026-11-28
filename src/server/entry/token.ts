import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** フォームのリンクなどに付けるランダムなトークン */
export function generateEditToken(): string {
  return randomBytes(32).toString("base64url");
}

/** DB にはトークン本体ではなくハッシュを保存する */
export function hashEditToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
