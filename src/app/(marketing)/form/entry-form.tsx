"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { interviewDateRange, interviewTimeSlots } from "@/lib/entry/constants";
import { toJstIso } from "@/lib/entry/datetime";
import type { EntryFormConfig, Question } from "@/lib/entry-form/config";
import {
  questionErrorKey,
  validateSubmission,
  type EntryFormInitial,
  type SubmissionErrors,
  type SubmissionInput,
} from "@/lib/entry-form/submission";
import { orpc } from "@/lib/orpc/client";
import { PREFECTURES } from "@/lib/prefectures";
import { cn } from "@/lib/utils";

const TIME_SLOTS = interviewTimeSlots();

/** スマホで押しやすい高さ・文字サイズ（16px 未満だと iOS で入力時に拡大される） */
const CONTROL = "h-12 bg-white text-base md:text-base";

type Values = {
  fullName: string;
  birthDate: string;
  phone: string;
  prefectureCode: string;
  interview1Date: string;
  interview1Time: string;
  interview2Date: string;
  interview2Time: string;
  answers: Record<string, string | string[]>;
  privacyConsent: boolean;
  website: string;
};

/**
 * LINE から開くフォーム。項目は管理画面の「フォームの内容」の設定に従う。
 * preview: 管理画面のプレビュー（保存しない）
 */
export function EntryForm({
  config,
  token,
  initial,
  preview = false,
}: {
  config: EntryFormConfig;
  token: string;
  initial: EntryFormInitial | null;
  preview?: boolean;
}) {
  const [values, setValues] = useState<Values>({
    fullName: initial?.fullName ?? "",
    birthDate: initial?.birthDate ?? "",
    phone: initial?.phone ?? "",
    prefectureCode: initial?.prefectureCode ? String(initial.prefectureCode) : "",
    interview1Date: initial?.interview1.date ?? "",
    interview1Time: initial?.interview1.time ?? "",
    interview2Date: initial?.interview2.date ?? "",
    interview2Time: initial?.interview2.time ?? "",
    answers: initial?.answers ?? {},
    privacyConsent: initial !== null,
    website: "",
  });
  const [errors, setErrors] = useState<SubmissionErrors>({});
  const [dateRange] = useState(() => interviewDateRange());
  const [done, setDone] = useState(false);

  const mutation = useMutation(
    orpc.entry.submit.mutationOptions({
      onSuccess: () => {
        setDone(true);
        window.scrollTo({ top: 0 });
      },
      onError: (error) => {
        const data = (error as { data?: { errors?: SubmissionErrors } }).data;
        if (data?.errors) setErrors(data.errors);
      },
    }),
  );

  const f = config.fields;

  function update<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }
  function setAnswer(id: string, value: string | string[]) {
    setValues((prev) => ({ ...prev, answers: { ...prev.answers, [id]: value } }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    mutation.reset();

    const slot = (date: string, time: string) => (date && time ? toJstIso(date, time) : "");
    const input: SubmissionInput = {
      token,
      fullName: values.fullName,
      birthDate: values.birthDate,
      phone: values.phone,
      prefectureCode: values.prefectureCode ? Number(values.prefectureCode) : 0,
      interviewAt1: slot(values.interview1Date, values.interview1Time),
      interviewAt2: slot(values.interview2Date, values.interview2Time),
      answers: values.answers,
      privacyConsent: values.privacyConsent,
      website: values.website,
    };

    const result = validateSubmission(config, input);
    if (!result.ok) {
      setErrors(result.errors);
      // 最初のエラーの項目へ
      requestAnimationFrame(() => document.querySelector("[aria-invalid=true]")?.scrollIntoView({ block: "center" }));
      return;
    }
    setErrors({});
    mutation.mutate(input);
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col gap-4 py-6 text-center">
        <p className="text-2xl font-bold">{config.completedTitle}</p>
        {config.completedBody && <p className="leading-8 whitespace-pre-wrap text-mist">{config.completedBody}</p>}
        <button
          type="button"
          onClick={() => setDone(false)}
          className="mx-auto mt-2 text-sm text-brand underline underline-offset-4 hover:no-underline"
        >
          回答を変更する
        </button>
      </div>
    );
  }

  const required = (on: boolean) => (on ? <RequiredMark /> : <OptionalMark />);

  return (
    <form onSubmit={handleSubmit} noValidate className="relative flex flex-col gap-6 text-left">
      {initial && (
        <p className="rounded-xl bg-sky px-4 py-3 text-sm leading-6">
          前回の回答を表示しています。変更して送信できます。
        </p>
      )}

      {f.fullName.enabled && (
        <Field label={f.fullName.label} mark={required(f.fullName.required)} htmlFor="fullName" error={errors.fullName}>
          <Input
            className={CONTROL}
            id="fullName"
            autoComplete="name"
            value={values.fullName}
            onChange={(e) => update("fullName", e.target.value)}
            aria-invalid={!!errors.fullName}
          />
        </Field>
      )}

      {f.birthDate.enabled && (
        <Field label={f.birthDate.label} mark={required(f.birthDate.required)} htmlFor="birthDate" error={errors.birthDate}>
          <Input
            className={CONTROL}
            id="birthDate"
            type="date"
            autoComplete="bday"
            value={values.birthDate}
            onChange={(e) => update("birthDate", e.target.value)}
            aria-invalid={!!errors.birthDate}
          />
        </Field>
      )}

      {f.phone.enabled && (
        <Field label={f.phone.label} mark={required(f.phone.required)} htmlFor="phone" error={errors.phone}>
          <Input
            className={CONTROL}
            id="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="09012345678"
            value={values.phone}
            onChange={(e) => update("phone", e.target.value)}
            aria-invalid={!!errors.phone}
          />
        </Field>
      )}

      {f.prefecture.enabled && (
        <Field
          label={f.prefecture.label}
          mark={required(f.prefecture.required)}
          htmlFor="prefectureCode"
          error={errors.prefectureCode}
        >
          <NativeSelect
            className={CONTROL}
            id="prefectureCode"
            value={values.prefectureCode}
            onChange={(e) => update("prefectureCode", e.target.value)}
            aria-invalid={!!errors.prefectureCode}
          >
            <option value="">選択してください</option>
            {PREFECTURES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {f.interview.enabled &&
        ([1, 2] as const).map((n) => {
          const dateKey = `interview${n}Date` as const;
          const timeKey = `interview${n}Time` as const;
          const error = errors[`interviewAt${n}`];
          return (
            <Field
              key={n}
              label={`${f.interview.label}（第${n}希望）`}
              mark={required(f.interview.required)}
              htmlFor={dateKey}
              error={error}
            >
              <div className="flex gap-2">
                <Input
                  id={dateKey}
                  type="date"
                  min={dateRange.min}
                  max={dateRange.max}
                  value={values[dateKey]}
                  onChange={(e) => update(dateKey, e.target.value)}
                  aria-invalid={!!error}
                  className={`${CONTROL} min-w-0 flex-1`}
                />
                <NativeSelect
                  aria-label={`第${n}希望の時刻`}
                  value={values[timeKey]}
                  onChange={(e) => update(timeKey, e.target.value)}
                  aria-invalid={!!error}
                  className={`${CONTROL} w-28 shrink-0`}
                >
                  <option value="">時刻</option>
                  {TIME_SLOTS.map((t) => (
                    <option key={t} value={t}>
                      {t}〜
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </Field>
          );
        })}

      {config.questions.map((q) => (
        <QuestionField
          key={q.id}
          question={q}
          value={values.answers[q.id]}
          error={errors[questionErrorKey(q.id)]}
          onChange={(v) => setAnswer(q.id, v)}
          mark={required(q.required)}
        />
      ))}

      {/* ボット対策のダミー項目（人間には見えない） */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input
          id="website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={values.website}
          onChange={(e) => update("website", e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2.5 text-base leading-6">
          <input
            type="checkbox"
            className="mt-0.5 size-5 accent-brand"
            checked={values.privacyConsent}
            onChange={(e) => update("privacyConsent", e.target.checked)}
            aria-invalid={!!errors.privacyConsent}
          />
          <span>
            <Link href="/privacy" target="_blank" className="underline">
              プライバシーポリシー
            </Link>
            に同意する
          </span>
        </label>
        {errors.privacyConsent && <p className="text-sm text-destructive">{errors.privacyConsent}</p>}
      </div>

      {mutation.isError && (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error.message && !/^(Internal|INTERNAL)/.test(mutation.error.message)
            ? mutation.error.message
            : "送信に失敗しました。時間をおいて再度お試しください。"}
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        disabled={mutation.isPending}
        className="h-14 rounded-full bg-line text-lg font-bold text-white hover:bg-[#05b34c] focus-visible:ring-line/40"
      >
        {mutation.isPending ? "送信中..." : config.submitLabel}
      </Button>
    </form>
  );
}

function QuestionField({
  question: q,
  value,
  error,
  onChange,
  mark,
}: {
  question: Question;
  value: string | string[] | undefined;
  error?: string;
  onChange: (value: string | string[]) => void;
  mark: React.ReactNode;
}) {
  const id = `q-${q.id}`;
  const text = typeof value === "string" ? value : "";

  if (q.type === "radio" || q.type === "checkbox") {
    const picked = q.type === "checkbox" ? (Array.isArray(value) ? value : []) : [text];
    return (
      <fieldset className="grid gap-2" aria-invalid={!!error}>
        <legend className="mb-1.5 flex items-center gap-2 text-base font-bold">
          {q.label}
          {mark}
        </legend>
        {q.help && <p className="-mt-1 text-sm whitespace-pre-wrap text-mist">{q.help}</p>}
        <div className="grid gap-2">
          {q.options.map((option) => {
            const checked = picked.includes(option);
            return (
              <label
                key={option}
                className={cn(
                  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border bg-white px-4 py-2.5 text-base",
                  checked ? "border-brand bg-sky" : "border-ink/15",
                )}
              >
                <input
                  type={q.type}
                  name={id}
                  className="size-5 shrink-0 accent-brand"
                  checked={checked}
                  onChange={(e) =>
                    q.type === "radio"
                      ? onChange(option)
                      : onChange(e.target.checked ? [...picked, option] : picked.filter((p) => p !== option))
                  }
                />
                {option}
              </label>
            );
          })}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </fieldset>
    );
  }

  return (
    <Field label={q.label} mark={mark} htmlFor={id} error={error} help={q.help}>
      {q.type === "textarea" ? (
        <Textarea
          id={id}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          className="min-h-28 bg-white text-base md:text-base"
        />
      ) : q.type === "select" ? (
        <NativeSelect id={id} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={CONTROL}>
          <option value="">選択してください</option>
          {q.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </NativeSelect>
      ) : (
        <Input id={id} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={CONTROL} />
      )}
    </Field>
  );
}

function RequiredMark() {
  return <span className="rounded bg-[#e5484d] px-1.5 py-0.5 text-xs font-bold text-white">必須</span>;
}

function OptionalMark() {
  return <span className="rounded bg-ink/10 px-1.5 py-0.5 text-xs font-bold text-mist">任意</span>;
}

function Field({
  label,
  mark,
  htmlFor,
  error,
  help,
  children,
}: {
  label: string;
  mark: React.ReactNode;
  htmlFor: string;
  error?: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor} className="flex items-center gap-2 text-base font-bold">
        {label}
        {mark}
      </Label>
      {help && <p className="text-sm whitespace-pre-wrap text-mist">{help}</p>}
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
