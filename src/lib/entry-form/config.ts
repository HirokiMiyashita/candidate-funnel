import { z } from "zod";

/**
 * LINE から開くフォームの項目の設定（管理画面の「フォームの内容」で編集）。
 * 決まった項目（氏名・生年月日・電話番号・都道府県・面談の希望日時）は表示・必須・ラベルを変えられ、
 * それとは別に自由な質問を追加できる。ブラウザとサーバーで共用。
 */

export const BUILTIN_FIELDS = ["fullName", "birthDate", "phone", "prefecture", "interview"] as const;
export type BuiltinField = (typeof BUILTIN_FIELDS)[number];

export const BUILTIN_FIELD_INFO: Record<BuiltinField, { name: string; description: string }> = {
  fullName: { name: "氏名", description: "登録者一覧の名前になります" },
  birthDate: { name: "生年月日", description: "年齢の表示に使います" },
  phone: { name: "電話番号", description: "以前のフォームの登録と同じ人をまとめるのにも使います" },
  prefecture: { name: "都道府県", description: "" },
  interview: { name: "面談の希望日時", description: "第1希望・第2希望の 2 つを選んでもらいます" },
};

export const QUESTION_TYPES = ["text", "textarea", "radio", "checkbox", "select"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  text: "記述（1 行）",
  textarea: "記述（複数行）",
  radio: "選択（1 つ）",
  select: "選択（1 つ・プルダウン）",
  checkbox: "選択（複数）",
};

export const hasOptions = (type: QuestionType) => type === "radio" || type === "checkbox" || type === "select";

export const FORM_LIMITS = {
  title: 60,
  description: 400,
  submitLabel: 20,
  completedTitle: 60,
  completedBody: 400,
  fieldLabel: 60,
  questionLabel: 200,
  questionHelp: 200,
  questions: 20,
  options: 20,
  option: 60,
  answerText: 200,
  answerTextarea: 2000,
} as const;

const L = FORM_LIMITS;

const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label}を入力してください`)
    .max(max, `${label}は${max}文字以内で入力してください`);

const fieldSettingSchema = z.object({
  enabled: z.boolean(),
  required: z.boolean(),
  label: text("項目名", L.fieldLabel),
});
export type FieldSetting = z.infer<typeof fieldSettingSchema>;

export const questionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{4,24}$/),
    type: z.enum(QUESTION_TYPES),
    label: text("質問", L.questionLabel),
    help: z.string().trim().max(L.questionHelp, `補足は${L.questionHelp}文字以内で入力してください`),
    required: z.boolean(),
    options: z
      .array(z.string().trim().min(1, "空の選択肢があります").max(L.option, `選択肢は${L.option}文字以内で入力してください`))
      .max(L.options, `選択肢は${L.options}個までです`),
  })
  .superRefine((q, ctx) => {
    if (hasOptions(q.type)) {
      if (q.options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "選択肢を 2 つ以上入力してください" });
      if (new Set(q.options).size !== q.options.length) {
        ctx.addIssue({ code: "custom", path: ["options"], message: "同じ選択肢があります" });
      }
    }
  });
export type Question = z.infer<typeof questionSchema>;

export const entryFormConfigSchema = z
  .object({
    title: text("見出し", L.title),
    description: z.string().trim().max(L.description, `説明は${L.description}文字以内で入力してください`),
    submitLabel: text("送信ボタンの文言", L.submitLabel),
    completedTitle: text("送信後の見出し", L.completedTitle),
    completedBody: z.string().trim().max(L.completedBody, `送信後の説明は${L.completedBody}文字以内で入力してください`),
    fields: z.object({
      fullName: fieldSettingSchema,
      birthDate: fieldSettingSchema,
      phone: fieldSettingSchema,
      prefecture: fieldSettingSchema,
      interview: fieldSettingSchema,
    }),
    questions: z.array(questionSchema).max(L.questions, `質問は${L.questions}個までです`),
  })
  .superRefine((c, ctx) => {
    const ids = c.questions.map((q) => q.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["questions"], message: "質問の ID が重複しています" });
  });

export type EntryFormConfig = z.infer<typeof entryFormConfigSchema>;

export const DEFAULT_ENTRY_FORM_CONFIG: EntryFormConfig = {
  title: "面談のご希望をお聞かせください",
  description: "1分ほどで回答できます。回答の内容は、ご相談とご紹介のためだけに使います。",
  submitLabel: "送信する",
  completedTitle: "ご回答ありがとうございます",
  completedBody: "担当者から LINE でご連絡します。このページは閉じて大丈夫です。",
  fields: {
    fullName: { enabled: true, required: true, label: "氏名" },
    birthDate: { enabled: true, required: true, label: "生年月日" },
    phone: { enabled: true, required: true, label: "電話番号" },
    prefecture: { enabled: true, required: true, label: "お住まいの都道府県" },
    interview: { enabled: true, required: true, label: "面談（お電話・30分ほど）の希望日時" },
  },
  questions: [],
};

/** DB の内容を検証して返す（壊れていたら初期値） */
export function parseEntryFormConfig(raw: unknown): EntryFormConfig {
  const parsed = entryFormConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_ENTRY_FORM_CONFIG;
}

/** 新しい質問の ID */
export function newQuestionId() {
  return Array.from({ length: 10 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
}
