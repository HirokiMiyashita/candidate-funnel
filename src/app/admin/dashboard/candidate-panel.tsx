import Link from "next/link";
import { adminPath } from "@/lib/admin-path";
import { CHANNEL_LABEL } from "@/lib/application-channel";
import { candidateName } from "@/lib/candidate-display";
import { ageFromBirthDate, formatDate, formatJstDateTime } from "@/lib/entry/datetime";
import type { api } from "@/lib/orpc/server";
import { prefectureName } from "@/lib/prefectures";
import { BlockedBadge, LineChatLink, NeedsReply } from "./line-actions";
import { LineChat } from "./line-chat";
import { NoteDeleteButton, NoteForm } from "./note-form";
import { PanelClose } from "./panel-close";
import { StatusSelect } from "./status-select";

type Detail = Awaited<ReturnType<typeof api.candidates.detail>>;
type StatusOption = { id: string; name: string; color: string };

/** 登録者一覧の右パネル（ステータス・LINE・フォームの回答・メモ） */
export function CandidatePanel({
  detail: c,
  statuses,
  closeHref,
}: {
  detail: Detail;
  statuses: StatusOption[];
  closeHref: string;
}) {
  const name = candidateName(c);
  const answer = c.latestAnswer;

  return (
    <aside
      aria-label={`${name} さんの詳細`}
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l bg-background shadow-xl"
    >
      <header className="flex items-start gap-3 border-b px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{name}</h2>
          <p className="text-sm text-muted-foreground">{formatJstDateTime(c.createdAt)} に登録</p>
        </div>
        <PanelClose href={closeHref} />
      </header>

      <div className="flex flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
        <section className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="w-20 text-sm text-muted-foreground sm:w-24">ステータス</span>
            {/* key: 別の人に切り替えたとき・一覧側で変更したときに作り直す */}
            <StatusSelect key={`${c.id}:${c.statusId}`} candidateId={c.id} personName={name} statusId={c.statusId} options={statuses} />
          </div>
          {c.statusUpdatedAt && (
            <p className="-mt-1.5 pl-23 text-xs text-muted-foreground sm:pl-27">{formatJstDateTime(c.statusUpdatedAt)} に変更</p>
          )}
          <div className="flex items-start gap-3">
            <span className="w-20 shrink-0 pt-1 text-sm text-muted-foreground sm:w-24">LINE</span>
            <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
              {c.lineLinked ? (
                <>
                  <span>
                    {c.lineDisplayName ?? "表示名なし"}
                    {c.lastMessageAt && (
                      <span className="text-muted-foreground">（最後のメッセージ: {formatJstDateTime(c.lastMessageAt)}）</span>
                    )}
                  </span>
                  {c.lineBlocked && (
                    <span className="flex flex-wrap items-center gap-2">
                      <BlockedBadge blocked />
                      <span className="text-xs text-muted-foreground">メッセージを送っても届きません</span>
                    </span>
                  )}
                  <NeedsReply candidateId={c.id} since={c.awaitingReplySince} />
                  <LineChatLink url={c.lineChatUrl} size="md" />
                  {!c.lineChatUrl && (
                    <span className="text-xs text-muted-foreground">
                      LINE の設定（LINE_CHANNEL_ACCESS_TOKEN）が無いため、チャットを開くリンクは出せません
                    </span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">未連携（以前の LP のフォームから登録した人）</span>
              )}
            </div>
          </div>
        </section>

        {c.lineLinked && (
          <Section title="LINE のトーク">
            {/* key: 別の人に切り替えたときに作り直す */}
            <LineChat
              key={c.id}
              candidateId={c.id}
              disabledReason={
                c.lineBlocked
                  ? "ブロックされているため、メッセージを送れません。"
                  : !c.lineConfigured
                    ? "LINE の設定（LINE_CHANNEL_ACCESS_TOKEN）が無いため、送れません。"
                    : null
              }
            />
            <p className="text-xs text-muted-foreground">
              届いたメッセージは、ここを開いている間に自動で既読になります。相手がこちらのメッセージを読んだかは、LINE
              の仕様で取得できません。
            </p>
          </Section>
        )}

        <Section title="その人の情報">
          <Info label="電話番号">
            {c.phone ? (
              <a href={`tel:${c.phone}`} className="font-medium underline-offset-4 hover:underline">
                {c.phone}
              </a>
            ) : (
              "—"
            )}
          </Info>
          <Info label="生年月日">
            {c.birthDate ? `${formatDate(c.birthDate)}（${ageFromBirthDate(c.birthDate)} 歳）` : "—"}
          </Info>
          <Info label="都道府県">{c.prefectureCode ? prefectureName(c.prefectureCode) : "—"}</Info>
          <Info label="流入元">
            {c.source ? (
              <>
                {c.source.campaign}
                {c.source.utmContent && (
                  <span className="block text-xs text-muted-foreground">utm_content: {c.source.utmContent}</span>
                )}
                {c.source.referrer && <span className="block text-xs text-muted-foreground">参照元: {c.source.referrer}</span>}
              </>
            ) : (
              <span className="text-muted-foreground">不明（LP の LINE ボタンを通らずに友だち追加した人など）</span>
            )}
          </Info>
        </Section>

        <Section title="フォームの回答">
          {!c.formAnsweredAt ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              まだフォームに回答していません。
            </p>
          ) : answer ? (
            <>
              <p className="text-xs text-muted-foreground">{formatJstDateTime(answer.answeredAt)} の回答</p>
              {(answer.interviewAt1 || answer.interviewAt2) && (
                <>
                  <Info label="第1希望">{answer.interviewAt1 ? formatJstDateTime(answer.interviewAt1) : "—"}</Info>
                  <Info label="第2希望">{answer.interviewAt2 ? formatJstDateTime(answer.interviewAt2) : "—"}</Info>
                </>
              )}
              {answer.answers.map((a) => (
                <div key={a.id} className="flex flex-col gap-0.5 text-sm">
                  <span className="text-muted-foreground">{a.label}</span>
                  <span className="break-words whitespace-pre-wrap">{Array.isArray(a.value) ? a.value.join("、") : a.value}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">回答の記録がありません。</p>
          )}
        </Section>

        {c.applications.length > 0 && (
          <Section title={`応募の記録（${c.applications.length} 件）`}>
            <ul className="flex flex-col divide-y rounded-lg border">
              {c.applications.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`${adminPath("/dashboard/applications")}?application=${a.id}`}
                    title="応募一覧でこの応募を開く"
                    className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50"
                  >
                    <span className="whitespace-nowrap">{formatJstDateTime(a.createdAt)}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {a.channel === "lp_form" ? a.campaign : CHANNEL_LABEL[a.channel]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={`メモ（${c.notes.length}）`}>
          <NoteForm key={c.id} candidateId={c.id} />
          {c.notes.length === 0 ? (
            <p className="text-sm text-muted-foreground">まだメモはありません。</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {c.notes.map((n) => (
                <li key={n.id} className="rounded-lg border bg-muted/30 px-3 py-2.5">
                  <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span>{n.authorEmail}</span>
                    <span>{formatJstDateTime(n.createdAt)}</span>
                    {n.isMine && (
                      <span className="ml-auto">
                        <NoteDeleteButton id={n.id} />
                      </span>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_1fr] gap-2 text-sm sm:grid-cols-[6rem_1fr]">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}
