"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatJstDateTime } from "@/lib/entry/datetime";
import { orpc } from "@/lib/orpc/client";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = {
  sticker: "［スタンプ］",
  image: "［画像］",
  video: "［動画］",
  audio: "［音声］",
  file: "［ファイル］",
  location: "［位置情報］",
  unsent: "（メッセージが取り消されました）",
};

/** 数秒ごとに新しいメッセージを確認する */
const POLL_MS = 5000;

/**
 * 右パネルの LINE のトーク。やり取りの表示・返信（Push API）・既読付け。
 * 届いたメッセージは、このトークを開いている間に自動で既読にする（相手の LINE に「既読」と表示される）
 */
export function LineChat({ candidateId, disabledReason }: { candidateId: string; disabledReason: string | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastMarked = useRef<string | null>(null);

  const query = useQuery(
    orpc.candidates.messages.queryOptions({
      input: { id: candidateId },
      refetchInterval: () => (document.visibilityState === "visible" ? POLL_MS : false),
    }),
  );
  const messages = query.data ?? [];

  const markRead = useMutation(orpc.candidates.markRead.mutationOptions({ onSuccess: () => query.refetch() }));
  const send = useMutation(
    orpc.candidates.sendMessage.mutationOptions({
      onSuccess: () => {
        setText("");
        query.refetch();
        // 要対応が外れたことを一覧に反映する
        router.refresh();
      },
    }),
  );

  // 未読の受信メッセージがあれば既読を付ける（同じメッセージで何度も呼ばない）
  const latestUnread = [...messages].reverse().find((m) => m.direction === "in" && !m.readMarkedAt && m.kind !== "unsent");
  useEffect(() => {
    if (!latestUnread || lastMarked.current === latestUnread.id || markRead.isPending) return;
    if (document.visibilityState !== "visible") return;
    lastMarked.current = latestUnread.id;
    markRead.mutate({ id: candidateId });
  }, [latestUnread, candidateId, markRead]);

  // 新しいメッセージが来たら一番下へ
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lastId]);

  function submit() {
    if (!text.trim() || send.isPending || disabledReason) return;
    send.mutate({ id: candidateId, text });
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border">
      <div ref={scrollRef} className="flex h-80 flex-col gap-2 overflow-y-auto bg-[#8cabd9]/25 px-3 py-3">
        {query.isPending ? (
          <p className="m-auto text-xs text-muted-foreground">読み込み中...</p>
        ) : query.isError ? (
          <p className="m-auto text-xs text-destructive">トークを読み込めませんでした</p>
        ) : messages.length === 0 ? (
          <p className="m-auto px-4 text-center text-xs text-muted-foreground">
            まだやり取りの記録はありません。
            <br />
            （この機能を入れる前のやり取り・LINE Official Account Manager から送ったメッセージは表示されません）
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.direction === "out";
            const body = m.kind === "text" || m.kind === "form_panel" ? m.body : (KIND_LABEL[m.kind] ?? "［メッセージ］");
            return (
              <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-0.5", mine ? "items-end self-end" : "items-start self-start")}>
                <p
                  className={cn(
                    "rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap",
                    mine
                      ? m.sentBy
                        ? "rounded-br-md bg-[#06c755] text-white"
                        : "rounded-br-md bg-[#06c755]/15 text-foreground"
                      : "rounded-bl-md bg-white shadow-sm",
                    m.kind !== "text" && m.kind !== "form_panel" && "text-muted-foreground",
                  )}
                >
                  {m.kind === "form_panel" && <span className="mr-1 text-xs">［フォームのパネル］</span>}
                  {body}
                </p>
                <span className="text-[11px] text-muted-foreground">
                  {formatJstDateTime(m.createdAt)}
                  {mine && (m.sentBy ? `・${m.sentBy}` : "・自動送信")}
                  {!mine && m.readMarkedAt && "・既読済み"}
                </span>
              </div>
            );
          })
        )}
      </div>

      {disabledReason ? (
        <p className="border-t bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">{disabledReason}</p>
      ) : (
        <div className="flex flex-col gap-2 border-t p-2.5">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="LINE で返信する"
            aria-label="LINE で返信する"
            maxLength={5000}
            className="min-h-16"
          />
          <div className="flex items-center gap-2">
            <span className="mr-auto text-[11px] text-muted-foreground">
              ⌘ / Ctrl + Enter で送信。月の送信数に含まれます
            </span>
            <Button type="button" size="sm" disabled={!text.trim() || send.isPending} onClick={submit}>
              {send.isPending ? "送信中..." : "送信"}
            </Button>
          </div>
          {send.isError && (
            <p role="alert" className="text-xs text-destructive">
              {send.error.message || "送れませんでした"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
