import { z } from "zod";
import type { FormPanel } from "./types";

/**
 * LINE の自動返信の文面（管理画面で編集）。
 * どの場面で送るか・フォームのパネルを付けるかはコードで決め、文面だけを編集できるようにしている。
 */

export type TemplateDef = {
  key: string;
  /** 管理画面での表示 */
  label: string;
  /** いつ送るか */
  description: string;
  /** グループ（管理画面の並び） */
  group: "unanswered" | "answered";
  /** 文面のあとにフォームのパネルを付けるか */
  withPanel?: boolean;
  /** 空（送らない）を許可するか */
  allowEmpty?: boolean;
  defaults: string[];
};

export const LINE_TEMPLATE_DEFS: TemplateDef[] = [
  // ---- フォーム未回答 ----
  {
    key: "follow",
    group: "unanswered",
    label: "友だち追加",
    description:
      "友だち追加されたとき（フォーム未回答の人。ブロック解除・追加し直しを含む）。文面のあとにフォームのパネルを送る（文面を空にするとパネルだけ）",
    withPanel: true,
    allowEmpty: true,
    defaults: ["友だち追加ありがとうございます！", "面談のご希望をお聞きするため、下のフォームからご回答をお願いします。"],
  },
  {
    key: "form_reminder",
    group: "unanswered",
    label: "未回答の人からのメッセージ",
    description:
      "フォームに回答していない人からメッセージが届いたとき。文面のあとにフォームのパネルを送る。空にすると自動では返信しない（パネルも送らない）",
    withPanel: true,
    allowEmpty: true,
    defaults: ["メッセージありがとうございます。", "お手数ですが、まずは下のフォームからご回答をお願いします。"],
  },
  // ---- フォーム回答済み ----
  {
    key: "form_completed",
    group: "answered",
    label: "フォームの回答直後",
    description: "フォームに初めて回答したとき（回答を変更したときは送らない）。空にすると送らない",
    allowEmpty: true,
    defaults: ["ご回答ありがとうございます！", "18時間以内に、こちらの LINE から担当者がご連絡します。"],
  },
  {
    key: "refollow_answered",
    group: "answered",
    label: "回答済みの人の友だち追加し直し",
    description:
      "フォームに回答済みの人が、ブロックを解除した・削除後に追加し直したとき（フォームのパネルは付けない）。空にすると送らない",
    allowEmpty: true,
    defaults: ["また友だち追加いただき、ありがとうございます。", "ご用件はこちらのトークでお送りください。担当者からご連絡します。"],
  },
  {
    key: "after_hours_message",
    group: "answered",
    label: "営業時間外のメッセージ",
    description:
      "フォームに回答済みの人から、営業時間外にメッセージが届いたとき。営業時間内は自動で返信しない（担当者が返信する）。空にすると営業時間外も返信しない",
    allowEmpty: true,
    defaults: [
      "メッセージありがとうございます。",
      "ただいま営業時間外のため、営業時間内に担当者からご連絡いたします。",
    ],
  },
];

export type TemplateMap = Record<string, string[]>;

export const TEMPLATE_MAX_MESSAGES = 3;
export const TEMPLATE_MAX_LENGTH = 1000;

const DEF_BY_KEY = new Map(LINE_TEMPLATE_DEFS.map((d) => [d.key, d]));

/** 保存・シミュレーター用の入力検証 */
export const templateMapSchema = z
  .record(
    z.string(),
    z
      .array(z.string().trim().min(1, "空のメッセージがあります").max(TEMPLATE_MAX_LENGTH))
      .max(TEMPLATE_MAX_MESSAGES, `1 つの場面で送れるのは ${TEMPLATE_MAX_MESSAGES} 通までです`),
  )
  .superRefine((map, ctx) => {
    for (const [key, messages] of Object.entries(map)) {
      const def = DEF_BY_KEY.get(key);
      if (!def) {
        ctx.addIssue({ code: "custom", path: [key], message: "不明な場面です" });
      } else if (messages.length === 0 && !def.allowEmpty) {
        ctx.addIssue({ code: "custom", path: [key], message: "メッセージを 1 つ以上入力してください" });
      }
    }
  });

/** DB の内容と初期値をまとめる（DB に無い・壊れている場面は初期値） */
export function resolveTemplates(rows: { key: string; messages: unknown }[]): TemplateMap {
  const map: TemplateMap = Object.fromEntries(LINE_TEMPLATE_DEFS.map((d) => [d.key, d.defaults]));
  for (const row of rows) {
    const def = DEF_BY_KEY.get(row.key);
    if (!def || !Array.isArray(row.messages)) continue;
    const messages = row.messages.filter((m): m is string => typeof m === "string" && m.trim() !== "");
    if (messages.length > 0 || def.allowEmpty) map[row.key] = messages.slice(0, TEMPLATE_MAX_MESSAGES);
  }
  return map;
}

/** 文面 */
export function renderTemplate(templates: TemplateMap, key: string): string[] {
  return templates[key] ?? DEF_BY_KEY.get(key)?.defaults ?? [];
}

// ---------------------------------------------------------------------------
// フォームのパネル
// ---------------------------------------------------------------------------

export const PANEL_LIMITS = { altText: 100, title: 40, body: 200, buttonLabel: 20, imageUrl: 1000 } as const;

export const formPanelSchema = z.object({
  altText: z.string().trim().min(1, "通知に出る文を入力してください").max(PANEL_LIMITS.altText),
  imageUrl: z
    .string()
    .trim()
    .max(PANEL_LIMITS.imageUrl)
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "画像の URL は https:// で始まるものを入力してください"),
  title: z.string().trim().min(1, "見出しを入力してください").max(PANEL_LIMITS.title),
  body: z.string().trim().max(PANEL_LIMITS.body),
  buttonLabel: z.string().trim().min(1, "ボタンの文言を入力してください").max(PANEL_LIMITS.buttonLabel),
}) satisfies z.ZodType<FormPanel>;

export const DEFAULT_FORM_PANEL: FormPanel = {
  altText: "面談のご希望をお聞かせください（フォームのご案内）",
  imageUrl: "",
  title: "面談のご希望をお聞かせください",
  body: "1分ほどで回答できます。下のボタンからフォームを開いてください。",
  buttonLabel: "フォームに回答する",
};

export function parseFormPanel(raw: unknown): FormPanel {
  const parsed = formPanelSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_FORM_PANEL;
}
