"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { businessHoursSchema, WEEKDAY_LABEL, WEEKDAYS, type BusinessHours } from "@/lib/business-hours";
import { orpc } from "@/lib/orpc/client";
import { cn } from "@/lib/utils";
import { PANEL_LIMITS, type TemplateDef, type TemplateMap } from "@/server/line/templates";
import type { FormPanel, OutMessage } from "@/server/line/types";

const MAX_MESSAGES = 3;
const MAX_LENGTH = 1000;

const GROUPS: { key: TemplateDef["group"]; title: string; description: string }[] = [
  { key: "unanswered", title: "友だち追加", description: "初めての友だち追加（フォームを送るのはこのときの 1 回だけ）" },
  { key: "answered", title: "その後のやり取り", description: "フォームの回答・追加し直し・メッセージが届いたとき" },
];

const STATE_LABEL: Record<string, string> = {
  awaiting_form: "フォーム未回答",
  answered: "フォーム回答済み",
};

function validatePanel(p: FormPanel) {
  const errors: Partial<Record<keyof FormPanel, string>> = {};
  if (!p.altText.trim()) errors.altText = "入力してください";
  if (!p.title.trim()) errors.title = "入力してください";
  if (!p.buttonLabel.trim()) errors.buttonLabel = "入力してください";
  if (p.imageUrl.trim() && !/^https:\/\/\S+$/.test(p.imageUrl.trim())) errors.imageUrl = "https:// で始まる URL を入力してください";
  for (const key of Object.keys(PANEL_LIMITS) as (keyof FormPanel)[]) {
    if (p[key].length > PANEL_LIMITS[key]) errors[key] = `${PANEL_LIMITS[key]}文字以内で入力してください`;
  }
  return errors;
}

const trimPanel = (p: FormPanel): FormPanel => ({
  altText: p.altText.trim(),
  imageUrl: p.imageUrl.trim(),
  title: p.title.trim(),
  body: p.body.trim(),
  buttonLabel: p.buttonLabel.trim(),
});

function validate(defs: TemplateDef[], values: TemplateMap) {
  const errors: Record<string, string> = {};
  for (const def of defs) {
    const messages = values[def.key] ?? [];
    if (messages.some((m) => !m.trim())) errors[def.key] = "空のメッセージがあります";
    else if (messages.some((m) => m.length > MAX_LENGTH)) errors[def.key] = `1 通 ${MAX_LENGTH} 文字以内にしてください`;
    else if (messages.length === 0 && !def.allowEmpty) errors[def.key] = "メッセージを 1 つ以上入力してください";
  }
  return errors;
}

export function LineAutoReplyEditor({
  defs,
  initial,
  initialPanel,
  defaultPanel,
  initialHours,
  now,
  configured,
}: {
  defs: TemplateDef[];
  initial: TemplateMap;
  initialPanel: FormPanel;
  defaultPanel: FormPanel;
  initialHours: BusinessHours;
  now: { open: boolean; holiday: string | null };
  configured: { channel: boolean; webhookUrl: string };
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(initial);
  const [savedPanel, setSavedPanel] = useState(initialPanel);
  const [panel, setPanel] = useState(initialPanel);
  const [savedHours, setSavedHours] = useState(initialHours);
  const [hours, setHours] = useState(initialHours);
  const [showErrors, setShowErrors] = useState(false);

  const panelDirty = JSON.stringify(panel) !== JSON.stringify(savedPanel);
  const hoursDirty = JSON.stringify(hours) !== JSON.stringify(savedHours);
  const isDirty = JSON.stringify(values) !== JSON.stringify(saved) || panelDirty || hoursDirty;
  const errors = validate(defs, values);
  const panelErrors = validatePanel(panel);
  const hoursResult = businessHoursSchema.safeParse(hours);
  const hoursError = hoursResult.success ? undefined : hoursResult.error.issues[0]?.message;
  const hasErrors = Object.keys(errors).length > 0 || Object.keys(panelErrors).length > 0 || !!hoursError;

  const save = useMutation(
    orpc.line.save.mutationOptions({
      onSuccess: () => {
        setSaved(values);
        setSavedPanel(panel);
        setSavedHours(hours);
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
    save.reset();
    if (hasErrors) {
      setShowErrors(true);
      return;
    }
    // 変更のあった場面だけ保存する
    const changed = Object.fromEntries(
      defs
        .filter((d) => JSON.stringify(values[d.key]) !== JSON.stringify(saved[d.key]))
        .map((d) => [d.key, values[d.key].map((m) => m.trim())]),
    );
    save.mutate({
      templates: changed,
      panel: panelDirty ? trimPanel(panel) : undefined,
      businessHours: hoursDirty ? hours : undefined,
    });
  }

  // シミュレーターには、エラーの無い場面の編集中の文面を渡す
  const draftForSimulator = Object.fromEntries(
    defs.filter((d) => !errors[d.key]).map((d) => [d.key, values[d.key].map((m) => m.trim())]),
  );
  const panelForSimulator = Object.keys(panelErrors).length === 0 ? trimPanel(panel) : undefined;

  return (
    <div className="-m-4 flex min-h-[calc(100svh-3.5rem)] flex-col md:-m-6">
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur md:px-6">
        <h1 className="mr-auto text-lg font-bold">LINE の自動返信</h1>
        {showErrors && hasErrors ? (
          <span role="alert" className="text-sm text-destructive">
            入力内容を確認してください
          </span>
        ) : save.isError ? (
          <span role="alert" className="text-sm text-destructive">
            保存できませんでした
          </span>
        ) : isDirty ? (
          <span className="text-sm text-amber-600">未保存の変更があります</span>
        ) : save.isSuccess ? (
          <span role="status" className="text-sm text-muted-foreground">
            保存しました。LINE の返信に反映されています
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!isDirty || save.isPending}
          onClick={() => {
            setValues(saved);
            setPanel(savedPanel);
            setHours(savedHours);
            setShowErrors(false);
          }}
        >
          元に戻す
        </Button>
        <Button type="button" size="sm" disabled={!isDirty || save.isPending} onClick={handleSave}>
          {save.isPending ? "保存中..." : "保存"}
        </Button>
      </div>

      <div className="grid flex-1 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-8 p-4 md:p-6">
          <SetupNotice configured={configured} />

          <HoursEditor
            hours={hours}
            now={now}
            dirty={hoursDirty}
            error={showErrors ? hoursError : undefined}
            onChange={setHours}
          />

          <PanelEditor
            panel={panel}
            defaultPanel={defaultPanel}
            errors={showErrors ? panelErrors : {}}
            dirty={panelDirty}
            onChange={setPanel}
          />

          {GROUPS.map((group) => (
            <section key={group.key} className="flex flex-col gap-3">
              <div>
                <h2 className="text-base font-semibold">{group.title}</h2>
                <p className="text-sm text-muted-foreground">{group.description}</p>
              </div>
              {defs
                .filter((d) => d.group === group.key)
                .map((def) => (
                  <TemplateCard
                    key={def.key}
                    def={def}
                    messages={values[def.key] ?? []}
                    error={showErrors ? errors[def.key] : undefined}
                    dirty={JSON.stringify(values[def.key]) !== JSON.stringify(saved[def.key])}
                    onChange={(messages) => setValues((prev) => ({ ...prev, [def.key]: messages }))}
                  />
                ))}
            </section>
          ))}
        </div>

        {/* 狭い画面では編集欄の下に置く（高さは画面の 7 割） */}
        <div className="border-t bg-muted/40 xl:border-t-0 xl:border-l">
          <div className="h-[70svh] p-4 xl:sticky xl:top-[3.6rem] xl:h-[calc(100svh-7.1rem)]">
            <Simulator templates={draftForSimulator} panel={panelForSimulator} />
          </div>
        </div>
      </div>
    </div>
  );
}

function SetupNotice({ configured }: { configured: { channel: boolean; webhookUrl: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">LINE との接続</span>
        {configured.channel ? (
          <span className="rounded-full bg-[#06c755]/10 px-2 py-0.5 text-xs font-medium text-[#05873a]">設定済み</span>
        ) : (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">未設定</span>
        )}
      </div>
      <p className="mt-2 text-muted-foreground">
        LINE Developers の Messaging API 設定で、Webhook URL に次の URL を登録し「Webhook の利用」をオンにしてください。
        {!configured.channel && " サーバーの環境変数 LINE_CHANNEL_SECRET と LINE_CHANNEL_ACCESS_TOKEN の設定も必要です。"}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs">{configured.webhookUrl}</code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(configured.webhookUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "コピーしました" : "コピー"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        LINE Official Account Manager の応答設定で「あいさつメッセージ」と「応答メッセージ」はオフにしてください（ここで設定した文面と二重に送られるため）。
      </p>
    </section>
  );
}

function TemplateCard({
  def,
  messages,
  error,
  dirty,
  onChange,
}: {
  def: TemplateDef;
  messages: string[];
  error?: string;
  dirty: boolean;
  onChange: (messages: string[]) => void;
}) {
  const baseId = useId();
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", error && "border-destructive/60")}>
      <div>
        <p className="flex items-center gap-2 font-medium">
          {def.label}
          {dirty && <span className="size-1.5 rounded-full bg-amber-500" title="未保存の変更" />}
        </p>
        <p className="text-xs text-muted-foreground">{def.description}</p>
      </div>

      {messages.length === 0 && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">自動では返信しません。</p>
      )}

      {messages.map((message, i) => (
        <div key={i} className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label htmlFor={`${baseId}-${i}`} className="text-xs text-muted-foreground">
              {i + 1} 通目
            </label>
            <span className="flex items-center gap-2">
              <span className={cn("text-xs tabular-nums", message.length > MAX_LENGTH ? "text-destructive" : "text-muted-foreground")}>
                {message.length}/{MAX_LENGTH}
              </span>
              {(messages.length > 1 || def.allowEmpty) && (
                <button
                  type="button"
                  onClick={() => onChange(messages.filter((_, j) => j !== i))}
                  className="text-xs text-muted-foreground hover:text-destructive"
                >
                  削除
                </button>
              )}
            </span>
          </div>
          <Textarea
            id={`${baseId}-${i}`}
            value={message}
            onChange={(e) => onChange(messages.map((m, j) => (j === i ? e.target.value : m)))}
            aria-invalid={!!error}
            className="min-h-16"
          />
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        {messages.length < MAX_MESSAGES && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...messages, ""])}>
            ＋ メッセージを追加
          </Button>
        )}
        {def.withPanel && <span className="text-xs text-muted-foreground">このあとにフォームのパネルが付きます</span>}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// シミュレーター
// ---------------------------------------------------------------------------

type ChatItem = { from: "user"; text: string } | { from: "bot"; message: OutMessage } | { from: "note"; text: string };

function Simulator({ templates, panel }: { templates: TemplateMap; panel?: FormPanel }) {
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [hoursMode, setHoursMode] = useState<"auto" | "open" | "closed">("auto");
  const [state, setState] = useState<string | null>(null);
  const [text, setText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const simulate = useMutation(
    orpc.line.simulate.mutationOptions({
      onSuccess: (res) => {
        setState(res.state);
        setChat((prev) => [
          ...prev,
          ...res.replies.map((message: OutMessage) => ({ from: "bot" as const, message })),
          ...(res.replies.length === 0 ? [{ from: "note" as const, text: "（返信なし）" }] : []),
        ]);
      },
    }),
  );
  const reset = useMutation(
    orpc.line.resetSimulator.mutationOptions({
      onSuccess: () => {
        setChat([]);
        setState(null);
      },
    }),
  );

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [chat]);

  type SimInput = Parameters<typeof simulate.mutate>[0]["input"];
  function send(item: ChatItem | null, input: SimInput) {
    if (item) setChat((prev) => [...prev, item]);
    simulate.mutate({ input, templates, panel, businessHours: hoursMode === "auto" ? undefined : hoursMode });
  }

  const busy = simulate.isPending || reset.isPending;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border bg-background">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold whitespace-nowrap">シミュレーター</p>
          <p className="truncate text-xs text-muted-foreground">
            状態: {state ? (STATE_LABEL[state] ?? state) : "未開始"}（登録者は作られません）
          </p>
        </div>
        <select
          aria-label="営業時間内・外のどちらとして試すか"
          value={hoursMode}
          onChange={(e) => setHoursMode(e.target.value as typeof hoursMode)}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          <option value="auto">今の時刻で判定</option>
          <option value="open">営業時間内として</option>
          <option value="closed">営業時間外として</option>
        </select>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => reset.mutate({})}>
          リセット
        </Button>
      </div>

      <div ref={scrollRef} className="flex flex-1 flex-col gap-2 overflow-y-auto bg-[#8cabd9]/25 px-3 py-4">
        {chat.length === 0 && (
          <div className="m-auto flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
            <p>LINE と同じ流れを試せます。</p>
            <Button type="button" size="sm" disabled={busy} onClick={() => send(null, { kind: "follow" })}>
              友だち追加する
            </Button>
          </div>
        )}
        {chat.map((item, i) =>
          item.from === "note" ? (
            <p key={i} className="self-center text-xs text-muted-foreground">
              {item.text}
            </p>
          ) : item.from === "user" ? (
            <p key={i} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#06c755] px-3 py-2 text-sm break-words whitespace-pre-wrap text-white">
              {item.text}
            </p>
          ) : item.message.type === "text" ? (
            <p key={i} className="max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white px-3 py-2 text-sm break-words whitespace-pre-wrap shadow-sm">
              {item.message.text}
            </p>
          ) : (
            <PanelPreview key={i} panel={item.message} />
          ),
        )}
        {simulate.isPending && <p className="self-start text-xs text-muted-foreground">送信中...</p>}
        {simulate.isError && (
          <p role="alert" className="self-start text-xs text-destructive">
            エラーになりました。リセットして試してください。
          </p>
        )}
      </div>

      {chat.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t bg-background px-3 py-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => send({ from: "note", text: "── フォームに回答した ──" }, { kind: "form_submitted" })}
            className="rounded-full border border-[#06c755] px-3 py-1 text-xs font-medium text-[#05873a] hover:bg-[#06c755]/10 disabled:opacity-40"
          >
            フォームに回答した
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => send({ from: "note", text: "── ブロック → ブロック解除 ──" }, { kind: "follow" })}
            className="rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
          >
            友だち追加し直す
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || busy) return;
          send({ from: "user", text }, { kind: "text", text });
          setText("");
        }}
        className="flex gap-2 border-t px-3 py-2"
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="メッセージを入力"
          aria-label="シミュレーターに送るメッセージ"
          disabled={chat.length === 0}
        />
        <Button type="submit" size="sm" disabled={busy || !text.trim() || chat.length === 0}>
          送信
        </Button>
      </form>
    </div>
  );
}

/** LINE で表示されるフォームのパネル（見た目の目安） */
function PanelPreview({ panel }: { panel: FormPanel & { uri?: string } }) {
  return (
    <div className="w-64 max-w-[85%] shrink-0 self-start overflow-hidden rounded-2xl bg-white shadow-sm">
      {panel.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- 任意の外部 URL を表示するため
        <img src={panel.imageUrl} alt="" className="aspect-[20/13] w-full bg-muted object-cover" />
      )}
      <div className="flex flex-col gap-1 px-4 pt-3 pb-2">
        <p className="font-bold break-words">{panel.title}</p>
        {panel.body && <p className="text-xs break-words whitespace-pre-wrap text-[#555]">{panel.body}</p>}
      </div>
      <div className="px-3 pb-3">
        {panel.uri ? (
          <a
            href={panel.uri}
            target="_blank"
            rel="noopener noreferrer"
            title="シミュレーターのリンクは本物のトークンではないため、開くと「有効期限切れ」の表示になります"
            className="flex h-10 items-center justify-center rounded-md bg-[#06c755] text-sm font-bold text-white"
          >
            {panel.buttonLabel}
          </a>
        ) : (
          <span className="flex h-10 items-center justify-center rounded-md bg-[#06c755] text-sm font-bold text-white">
            {panel.buttonLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function PanelEditor({
  panel,
  defaultPanel,
  errors,
  dirty,
  onChange,
}: {
  panel: FormPanel;
  defaultPanel: FormPanel;
  errors: Partial<Record<keyof FormPanel, string>>;
  dirty: boolean;
  onChange: (panel: FormPanel) => void;
}) {
  const baseId = useId();
  const fields: { key: keyof FormPanel; label: string; hint?: string; multiline?: boolean }[] = [
    {
      key: "imageUrl",
      label: "画像の URL（任意）",
      hint: "https:// で始まる JPEG・PNG（横:縦 = 20:13 で表示。1MB 以下）。空なら画像なし。画像をタップしてもフォームが開きます",
    },
    { key: "title", label: "見出し" },
    { key: "body", label: "説明", multiline: true },
    { key: "buttonLabel", label: "ボタンの文言" },
    { key: "altText", label: "通知・トーク一覧に出る文" },
  ];
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          フォームのパネル
          {dirty && <span className="size-1.5 rounded-full bg-amber-500" title="未保存の変更" />}
        </h2>
        <p className="text-sm text-muted-foreground">
          初めての友だち追加のときに送る、フォームを開くボタン付きのメッセージ（1 人につき 1 回）。リンクは人ごとに自動で付きます（1 年間有効・何度でも開けます）。
        </p>
      </div>
      <div className="grid gap-4 rounded-xl border bg-card p-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex flex-col gap-3">
          {fields.map((f) => (
            <div key={f.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor={`${baseId}-${f.key}`} className="text-sm font-medium">
                  {f.label}
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {panel[f.key].length}/{PANEL_LIMITS[f.key]}
                </span>
              </div>
              {f.multiline ? (
                <Textarea
                  id={`${baseId}-${f.key}`}
                  value={panel[f.key]}
                  onChange={(e) => onChange({ ...panel, [f.key]: e.target.value })}
                  aria-invalid={!!errors[f.key]}
                  className="min-h-16"
                />
              ) : (
                <Input
                  id={`${baseId}-${f.key}`}
                  value={panel[f.key]}
                  inputMode={f.key === "imageUrl" ? "url" : undefined}
                  onChange={(e) => onChange({ ...panel, [f.key]: e.target.value })}
                  aria-invalid={!!errors[f.key]}
                />
              )}
              {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
              {errors[f.key] && <p className="text-sm text-destructive">{errors[f.key]}</p>}
            </div>
          ))}
          <button
            type="button"
            onClick={() => onChange(defaultPanel)}
            className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            初期値に戻す
          </button>
        </div>
        <div className="flex flex-col items-start gap-2 rounded-lg bg-[#8cabd9]/25 p-3">
          <span className="text-xs text-muted-foreground">表示の目安</span>
          <PanelPreview panel={panel} />
        </div>
      </div>
    </section>
  );
}

function HoursEditor({
  hours,
  now,
  dirty,
  error,
  onChange,
}: {
  hours: BusinessHours;
  now: { open: boolean; holiday: string | null };
  dirty: boolean;
  error?: string;
  onChange: (hours: BusinessHours) => void;
}) {
  const setDay = (key: (typeof WEEKDAYS)[number], patch: Partial<BusinessHours["days"]["mon"]>) =>
    onChange({ ...hours, days: { ...hours.days, [key]: { ...hours.days[key], ...patch } } });
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold">
          営業時間
          {dirty && <span className="size-1.5 rounded-full bg-amber-500" title="未保存の変更" />}
        </h2>
        <p className="text-sm text-muted-foreground">
          フォームに回答済みの人からのメッセージは、営業時間外だけ自動で返信します（営業時間内は担当者が返信）。
          いまは
          <span className={cn("mx-1 font-medium", now.open ? "text-[#05873a]" : "text-amber-700")}>
            {now.open ? "営業時間内" : "営業時間外"}
          </span>
          です{now.holiday && `（今日は祝日: ${now.holiday}）`}。保存済みの設定での判定です。
        </p>
      </div>
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        {WEEKDAYS.map((key) => {
          const day = hours.days[key];
          return (
            <div key={key} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="w-6 font-medium">{WEEKDAY_LABEL[key]}</span>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-4" checked={day.open} onChange={(e) => setDay(key, { open: e.target.checked })} />
                営業
              </label>
              {day.open ? (
                <span className="flex items-center gap-1.5">
                  <Input
                    type="time"
                    aria-label={`${WEEKDAY_LABEL[key]}曜の開始`}
                    value={day.start}
                    onChange={(e) => setDay(key, { start: e.target.value })}
                    className="h-8 w-28"
                  />
                  〜
                  <Input
                    type="time"
                    aria-label={`${WEEKDAY_LABEL[key]}曜の終了`}
                    value={day.end}
                    onChange={(e) => setDay(key, { end: e.target.value })}
                    className="h-8 w-28"
                  />
                </span>
              ) : (
                <span className="text-muted-foreground">休み</span>
              )}
            </div>
          );
        })}
        <label className="mt-2 flex items-center gap-2 border-t pt-3 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={hours.closedOnHolidays}
            onChange={(e) => onChange({ ...hours, closedOnHolidays: e.target.checked })}
          />
          祝日は休み（日本の祝日・振替休日）
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </section>
  );
}
