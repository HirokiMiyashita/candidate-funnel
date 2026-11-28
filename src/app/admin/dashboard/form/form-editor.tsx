"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { EntryForm } from "@/app/(marketing)/form/entry-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  BUILTIN_FIELD_INFO,
  BUILTIN_FIELDS,
  entryFormConfigSchema,
  FORM_LIMITS as L,
  hasOptions,
  newQuestionId,
  QUESTION_TYPE_LABEL,
  QUESTION_TYPES,
  type EntryFormConfig,
  type Question,
  type QuestionType,
} from "@/lib/entry-form/config";
import { orpc } from "@/lib/orpc/client";
import { cn } from "@/lib/utils";

/** 選択肢は 1 行 1 つで編集する（保存時に空行を除く） */
function clean(config: EntryFormConfig): EntryFormConfig {
  return {
    ...config,
    questions: config.questions.map((q) => ({
      ...q,
      options: hasOptions(q.type) ? q.options.map((o) => o.trim()).filter(Boolean) : [],
    })),
  };
}

export function FormEditor({
  initial,
  defaults,
  previewClassName,
}: {
  initial: EntryFormConfig;
  defaults: EntryFormConfig;
  previewClassName: string;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [config, setConfig] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const isDirty = JSON.stringify(config) !== JSON.stringify(saved);

  const mutation = useMutation(
    orpc.entry.updateConfig.mutationOptions({
      onSuccess: (data) => {
        setSaved(data);
        setConfig(data);
        router.refresh();
      },
    }),
  );

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  function handleSave() {
    mutation.reset();
    const result = entryFormConfigSchema.safeParse(clean(config));
    if (!result.success) {
      const next: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join(".");
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    mutation.mutate(result.data);
  }

  const err = (key: string) => errors[key] ?? Object.entries(errors).find(([k]) => k.startsWith(`${key}.`))?.[1];

  function setQuestion(index: number, patch: Partial<Question>) {
    setConfig((prev) => ({ ...prev, questions: prev.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) }));
  }
  function moveQuestion(index: number, delta: number) {
    setConfig((prev) => {
      const next = [...prev.questions];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return { ...prev, questions: next };
    });
  }

  const hasErrors = Object.keys(errors).length > 0;

  return (
    <div className="-m-4 flex min-h-[calc(100svh-3.5rem)] flex-col md:-m-6">
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur md:px-6">
        <h1 className="mr-auto text-lg font-bold">フォームの内容</h1>
        {hasErrors ? (
          <span role="alert" className="text-sm text-destructive">
            入力内容を確認してください
          </span>
        ) : mutation.isError ? (
          <span role="alert" className="text-sm text-destructive">
            保存できませんでした
          </span>
        ) : isDirty ? (
          <span className="text-sm text-amber-600">未保存の変更があります</span>
        ) : mutation.isSuccess ? (
          <span role="status" className="text-sm text-muted-foreground">
            保存しました。フォームに反映されています
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!isDirty || mutation.isPending}
          onClick={() => {
            setConfig(saved);
            setErrors({});
          }}
        >
          元に戻す
        </Button>
        <Button type="button" size="sm" disabled={!isDirty || mutation.isPending} onClick={handleSave}>
          {mutation.isPending ? "保存中..." : "保存"}
        </Button>
      </div>

      <div className="grid flex-1 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-8 p-4 md:p-6">
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
            LINE の友だち追加のあとに届くリンクから開くフォームです。保存するとすぐに反映されます。
            項目を変えても、それまでの回答は回答時点の質問文と一緒に残ります。
          </p>

          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold">見出し・文言</h2>
            <div className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              <TextInput label="見出し" value={config.title} max={L.title} error={err("title")} onChange={(v) => setConfig({ ...config, title: v })} />
              <TextInput
                label="説明（空なら表示しない）"
                multiline
                value={config.description}
                max={L.description}
                error={err("description")}
                onChange={(v) => setConfig({ ...config, description: v })}
              />
              <TextInput
                label="送信ボタンの文言"
                value={config.submitLabel}
                max={L.submitLabel}
                error={err("submitLabel")}
                onChange={(v) => setConfig({ ...config, submitLabel: v })}
              />
              <TextInput
                label="送信後の見出し"
                value={config.completedTitle}
                max={L.completedTitle}
                error={err("completedTitle")}
                onChange={(v) => setConfig({ ...config, completedTitle: v })}
              />
              <TextInput
                label="送信後の説明"
                multiline
                value={config.completedBody}
                max={L.completedBody}
                error={err("completedBody")}
                onChange={(v) => setConfig({ ...config, completedBody: v })}
              />
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-base font-semibold">基本の項目</h2>
              <p className="text-sm text-muted-foreground">
                登録者一覧の情報になる項目です。使わない項目は「表示」を外してください。
              </p>
            </div>
            <ul className="flex flex-col divide-y rounded-xl border bg-card">
              {BUILTIN_FIELDS.map((key) => {
                const field = config.fields[key];
                const set = (patch: Partial<typeof field>) =>
                  setConfig((prev) => ({ ...prev, fields: { ...prev.fields, [key]: { ...prev.fields[key], ...patch } } }));
                return (
                  <li key={key} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:gap-4">
                    <div className="sm:w-36 sm:shrink-0">
                      <p className="font-medium">{BUILTIN_FIELD_INFO[key].name}</p>
                      {BUILTIN_FIELD_INFO[key].description && (
                        <p className="text-xs text-muted-foreground">{BUILTIN_FIELD_INFO[key].description}</p>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex flex-wrap gap-4 text-sm">
                        <Check label="表示" checked={field.enabled} onChange={(v) => set({ enabled: v })} />
                        <Check label="必須" checked={field.required} disabled={!field.enabled} onChange={(v) => set({ required: v })} />
                      </div>
                      <Input
                        aria-label={`${BUILTIN_FIELD_INFO[key].name}の項目名`}
                        value={field.label}
                        disabled={!field.enabled}
                        onChange={(e) => set({ label: e.target.value })}
                        aria-invalid={!!err(`fields.${key}`)}
                      />
                      {err(`fields.${key}`) && <p className="text-sm text-destructive">{err(`fields.${key}`)}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-base font-semibold">追加の質問（{config.questions.length}/{L.questions}）</h2>
              <p className="text-sm text-muted-foreground">基本の項目のあとに表示されます。回答は登録者一覧の詳細で確認できます。</p>
            </div>
            {config.questions.map((q, i) => (
              <QuestionCard
                key={q.id}
                question={q}
                index={i}
                count={config.questions.length}
                error={(path: string) => err(`questions.${i}${path ? `.${path}` : ""}`)}
                onChange={(patch) => setQuestion(i, patch)}
                onMove={(d) => moveQuestion(i, d)}
                onRemove={() => setConfig((prev) => ({ ...prev, questions: prev.questions.filter((_, j) => j !== i) }))}
              />
            ))}
            <div className="flex flex-wrap items-center gap-3">
              {config.questions.length < L.questions && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setConfig((prev) => ({
                      ...prev,
                      questions: [
                        ...prev.questions,
                        { id: newQuestionId(), type: "radio", label: "", help: "", required: true, options: ["", ""] },
                      ],
                    }))
                  }
                >
                  ＋ 質問を追加
                </Button>
              )}
              <button
                type="button"
                onClick={() => setConfig(defaults)}
                className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                すべて初期値に戻す
              </button>
            </div>
          </section>
        </div>

        {/* プレビュー（保存前の内容。送信はされない） */}
        <div className="border-t bg-muted/40 xl:border-t-0 xl:border-l">
          <div className="p-4 xl:sticky xl:top-[3.6rem] xl:h-[calc(100svh-7.1rem)] xl:overflow-y-auto">
            <p className="mb-2 text-xs text-muted-foreground">プレビュー（送信はされません）</p>
            <div className={cn(previewClassName, "overflow-hidden rounded-2xl border bg-sky! px-4 py-6")}>
              <h2 className="text-xl leading-snug font-bold">{config.title}</h2>
              {config.description && <p className="mt-2 text-sm leading-7 whitespace-pre-wrap text-mist">{config.description}</p>}
              <div className="mt-5 rounded-2xl border border-ink/10 bg-white p-4">
                <EntryForm config={clean(config)} token="preview" initial={null} preview />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function QuestionCard({
  question: q,
  index,
  count,
  error,
  onChange,
  onMove,
  onRemove,
}: {
  question: Question;
  index: number;
  count: number;
  error: (path: string) => string | undefined;
  onChange: (patch: Partial<Question>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", error("") && "border-destructive/60")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm font-medium">質問 {index + 1}</span>
        <Button type="button" variant="ghost" size="sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="上へ">
          ↑
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="下へ">
          ↓
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} className="text-muted-foreground hover:text-destructive">
          削除
        </Button>
      </div>
      <TextInput label="質問" value={q.label} max={L.questionLabel} error={error("label")} onChange={(v) => onChange({ label: v })} />
      <TextInput label="補足（任意）" value={q.help} max={L.questionHelp} error={error("help")} onChange={(v) => onChange({ help: v })} />
      <div className="flex flex-wrap items-center gap-4">
        <label htmlFor={`${id}-type`} className="text-sm">
          回答の形式
        </label>
        <NativeSelect
          id={`${id}-type`}
          value={q.type}
          onChange={(e) => {
            const type = e.target.value as QuestionType;
            onChange({ type, options: hasOptions(type) && q.options.length === 0 ? ["", ""] : q.options });
          }}
          className="w-auto"
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABEL[t]}
            </option>
          ))}
        </NativeSelect>
        <Check label="必須" checked={q.required} onChange={(v) => onChange({ required: v })} />
      </div>
      {hasOptions(q.type) && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-options`} className="text-sm">
            選択肢（1 行に 1 つ。{L.options} 個まで）
          </label>
          <Textarea
            id={`${id}-options`}
            value={q.options.join("\n")}
            onChange={(e) => onChange({ options: e.target.value.split("\n") })}
            aria-invalid={!!error("options")}
            className="min-h-24"
          />
          {error("options") && <p className="text-sm text-destructive">{error("options")}</p>}
        </div>
      )}
    </div>
  );
}

function TextInput({
  label,
  value,
  max,
  error,
  multiline,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  error?: string;
  multiline?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
        <span className={cn("text-xs tabular-nums", value.length > max ? "text-destructive" : "text-muted-foreground")}>
          {value.length}/{max}
        </span>
      </div>
      {multiline ? (
        <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className="min-h-16" />
      ) : (
        <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} />
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function Check({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={cn("flex items-center gap-2 text-sm", disabled && "opacity-50")}>
      <input
        type="checkbox"
        className="size-4"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
