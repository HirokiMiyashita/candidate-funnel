import { z } from "zod";
import { isSelectableInterviewSlot, isValidBirthDate, normalizePhone } from "@/lib/entry/schema";
import { FORM_LIMITS, hasOptions, type EntryFormConfig, type Question, type QuestionType } from "./config";

/**
 * フォームの送信内容。項目は管理画面の設定で変わるため、形だけをここで決め、
 * 必須・形式のチェックは validateSubmission（設定を見て判断）で行う。ブラウザとサーバーで共用。
 */
export const submissionInputSchema = z.object({
  /** LINE で送ったリンクのトークン（どの LINE の人の回答か） */
  token: z.string().min(1).max(200),
  fullName: z.string().max(200),
  birthDate: z.string().max(20),
  phone: z.string().max(40),
  /** 0 = 未選択 */
  prefectureCode: z.number().int().min(0).max(47),
  interviewAt1: z.string().max(40),
  interviewAt2: z.string().max(40),
  answers: z.record(z.string().max(30), z.union([z.string().max(FORM_LIMITS.answerTextarea), z.array(z.string().max(100)).max(30)])),
  privacyConsent: z.boolean(),
  /** ボット対策のダミー項目（人間には見えない。値が入っていたらボットとみなす） */
  website: z.string().max(200).optional(),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;

/** 前回の回答（フォームを開き直したときに表示する） */
export type EntryFormInitial = {
  fullName: string;
  birthDate: string;
  phone: string;
  prefectureCode: number;
  interview1: { date: string; time: string };
  interview2: { date: string; time: string };
  answers: Record<string, string | string[]>;
};

export type SavedAnswer = { id: string; label: string; type: QuestionType; value: string | string[] };

/** 検証済みの内容（表示しない・未入力の項目は null） */
export type ValidSubmission = {
  fullName: string | null;
  birthDate: string | null;
  phone: string | null;
  prefectureCode: number | null;
  interviewAt1: string | null;
  interviewAt2: string | null;
  answers: SavedAnswer[];
};

/** エラーのキー: 決まった項目は項目名、自由な質問は "q:<id>"、同意は "privacyConsent" */
export type SubmissionErrors = Record<string, string>;

export const questionErrorKey = (id: string) => `q:${id}`;

function validateAnswer(q: Question, raw: string | string[] | undefined): { value: string | string[] | null; error?: string } {
  if (q.type === "checkbox") {
    const picked = (Array.isArray(raw) ? raw : []).filter((v) => q.options.includes(v));
    if (picked.length === 0) return q.required ? { value: null, error: "1 つ以上選択してください" } : { value: null };
    // 選択肢の並び順でそろえる
    return { value: q.options.filter((o) => picked.includes(o)) };
  }
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    return q.required ? { value: null, error: hasOptions(q.type) ? "選択してください" : "入力してください" } : { value: null };
  }
  if (hasOptions(q.type) && !q.options.includes(value)) return { value: null, error: "選択肢から選んでください" };
  const max = q.type === "textarea" ? FORM_LIMITS.answerTextarea : FORM_LIMITS.answerText;
  if (value.length > max) return { value: null, error: `${max}文字以内で入力してください` };
  return { value };
}

export function validateSubmission(
  config: EntryFormConfig,
  input: SubmissionInput,
): { ok: true; data: ValidSubmission } | { ok: false; errors: SubmissionErrors } {
  const f = config.fields;
  const errors: SubmissionErrors = {};
  const data: ValidSubmission = {
    fullName: null,
    birthDate: null,
    phone: null,
    prefectureCode: null,
    interviewAt1: null,
    interviewAt2: null,
    answers: [],
  };

  if (f.fullName.enabled) {
    const v = input.fullName.trim();
    if (!v) {
      if (f.fullName.required) errors.fullName = "氏名を入力してください";
    } else if (v.length > 100) errors.fullName = "氏名は 100 文字以内で入力してください";
    else data.fullName = v;
  }

  if (f.birthDate.enabled) {
    const v = input.birthDate;
    if (!v) {
      if (f.birthDate.required) errors.birthDate = "生年月日を入力してください";
    } else if (!isValidBirthDate(v)) errors.birthDate = "正しい生年月日を入力してください";
    else data.birthDate = v;
  }

  if (f.phone.enabled) {
    const v = normalizePhone(input.phone);
    if (!v) {
      if (f.phone.required) errors.phone = "電話番号を入力してください";
    } else if (!/^0\d{9,10}$/.test(v)) errors.phone = "電話番号の形式が正しくありません";
    else data.phone = v;
  }

  if (f.prefecture.enabled) {
    if (!input.prefectureCode) {
      if (f.prefecture.required) errors.prefectureCode = "都道府県を選択してください";
    } else data.prefectureCode = input.prefectureCode;
  }

  if (f.interview.enabled) {
    const [a, b] = [input.interviewAt1, input.interviewAt2];
    if (!a) {
      if (f.interview.required) errors.interviewAt1 = "面談の希望日時を選択してください";
    } else if (!isSelectableInterviewSlot(a)) errors.interviewAt1 = "選択できる範囲の日時を選択してください";
    if (!b) {
      if (f.interview.required) errors.interviewAt2 = "面談の希望日時を選択してください";
    } else if (!isSelectableInterviewSlot(b)) errors.interviewAt2 = "選択できる範囲の日時を選択してください";
    else if (a && a === b) errors.interviewAt2 = "第1希望と異なる日時を選択してください";
    if (!errors.interviewAt1 && !errors.interviewAt2) {
      data.interviewAt1 = a || null;
      data.interviewAt2 = b || null;
    }
  }

  for (const q of config.questions) {
    const { value, error } = validateAnswer(q, input.answers[q.id]);
    if (error) errors[questionErrorKey(q.id)] = error;
    else if (value !== null) data.answers.push({ id: q.id, label: q.label, type: q.type, value });
  }

  if (!input.privacyConsent) errors.privacyConsent = "プライバシーポリシーへの同意が必要です";

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, data };
}

/** 保存済みの回答（applications.answers）を読む */
export function parseSavedAnswers(raw: unknown): SavedAnswer[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a) => {
    if (!a || typeof a !== "object") return [];
    const { id, label, type, value } = a as Record<string, unknown>;
    if (typeof id !== "string" || typeof label !== "string") return [];
    if (typeof value !== "string" && !(Array.isArray(value) && value.every((v) => typeof v === "string"))) return [];
    return [{ id, label, type: (typeof type === "string" ? type : "text") as QuestionType, value }];
  });
}
