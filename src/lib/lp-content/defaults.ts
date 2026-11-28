import { lpContentSchema, type LpContent } from "./schema";

/**
 * LP の初期値。DB に保存されていない場合、または保存内容が壊れている場合に使う。
 * 管理画面の「LP の内容」で編集・保存すると DB の内容が優先される。
 */
export const DEFAULT_LP_CONTENT: LpContent = {
  basic: {
    serviceName: "キャリア相談（仮）",
    companyName: "株式会社〇〇（仮）",
  },
  contact: {
    lineUrl: "https://line.me/R/ti/p/@243hzoup",
    lineLabel: "LINEで友だち追加する",
    lineNote: "友だち追加すると、面談のご希望をお聞きするフォームが届きます。",
  },
  hero: {
    title: ["次の職場の話を、", "30分だけ", "聞かせてください。"],
    lead: "まずはLINEで友だち追加するだけ。あなたの希望に合う求人を、担当者が無料でご紹介します。",
    notes: ["相談・紹介はすべて無料", "LINEなら24時間メッセージOK", "面談は電話で完結"],
  },
  forYou: {
    title: "こんな方のご相談をお待ちしています",
    items: [
      "今の仕事を続けるか迷っている",
      "自分に合う仕事がわからない",
      "給料や休みの条件を見直したい",
      "忙しくて求人を探す時間がない",
    ],
  },
  steps: {
    title: "ご相談の流れ",
    items: [
      { title: "LINEで友だち追加", body: "友だち追加すると、面談のご希望をお聞きするフォームがLINEに届きます。" },
      { title: "フォームに回答", body: "1分ほどで回答できます。担当者からLINEでご連絡します。（仮）" },
      { title: "電話で面談", body: "選んだ日時に30分ほど、希望や不安をお聞きします。" },
      { title: "求人のご紹介", body: "条件に合う求人をご紹介します。応募するかはご自身で決められます。" },
    ],
  },
  faq: {
    title: "よくある質問",
    items: [
      { q: "費用はかかりますか？", a: "相談から求人のご紹介まで、すべて無料です。" },
      { q: "今の仕事を続けながらでも相談できますか？", a: "はい。在職中の方からのご相談も多くいただいています。面談の日時はご都合に合わせて選べます。" },
      { q: "相談したら必ず転職しないといけませんか？", a: "いいえ。話を聞いてから決めていただいて大丈夫です。" },
      { q: "面談はどこで行いますか？", a: "お電話で行います。来社いただく必要はありません。（仮）" },
      { q: "選んだ日時の都合が悪くなりました。", a: "LINEに届いたフォームをもう一度開くと、回答を変更できます。LINEでメッセージを送っていただいても大丈夫です。" },
    ],
  },
};

/**
 * DB の内容を検証して返す。項目単位で壊れていたらその項目だけ初期値に戻す
 * （将来項目を追加したときに、古い保存データでも表示できるように）。
 */
export function parseLpContent(raw: unknown): LpContent {
  if (!raw || typeof raw !== "object") return DEFAULT_LP_CONTENT;

  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_LP_CONTENT) as (keyof LpContent)[]) {
    const saved = (raw as Record<string, unknown>)[key];
    // 後から追加した項目は初期値で補う（その項目が無いだけで、セクション全体が初期値に戻らないように）
    const withNewFields = saved && typeof saved === "object" ? { ...DEFAULT_LP_CONTENT[key], ...saved } : saved;
    const section = lpContentSchema.shape[key].safeParse(withNewFields);
    merged[key] = section.success ? section.data : DEFAULT_LP_CONTENT[key];
  }
  return merged as LpContent;
}
