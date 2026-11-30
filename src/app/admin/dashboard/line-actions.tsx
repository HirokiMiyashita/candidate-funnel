"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { orpc } from "@/lib/orpc/client";
import { formatJstDateTime } from "@/lib/entry/datetime";
import { cn } from "@/lib/utils";

/** LINE Official Account Manager で、その人とのチャットを開く */
export function LineChatLink({ url, size = "sm" }: { url: string | null; size?: "sm" | "md" }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title="LINE Official Account Manager でこの人とのチャットを開く"
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-[#06c755] font-medium whitespace-nowrap text-white hover:bg-[#05b34c]",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
      )}
    >
      LINE で開く
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" className="size-3" aria-hidden="true">
        <path d="M6 3h7v7M13 3L5 11" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

/** LINE でブロックされている（メッセージは届かない。友だち追加し直すと自動で外れる） */
export function BlockedBadge({ blocked }: { blocked: boolean }) {
  if (!blocked) return null;
  return (
    <span
      title="LINE でブロックされています。メッセージを送っても届きません（友だち追加し直すと自動で外れます）"
      className="rounded-full bg-zinc-700 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white"
    >
      ブロック中
    </span>
  );
}

/** 要対応（LINE でメッセージが届いて未対応）のバッジ（一覧用。解除は右パネルで行う） */
export function NeedsReplyBadge({ since }: { since: string | null }) {
  if (!since) return null;
  return (
    <span
      title={`${formatJstDateTime(since)} から未対応のメッセージがあります`}
      className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white"
    >
      要対応
    </span>
  );
}

/** 要対応の表示と「対応済みにする」ボタン（右パネル用） */
export function NeedsReply({ candidateId, since }: { candidateId: string; since: string | null }) {
  const router = useRouter();
  const mutation = useMutation(orpc.candidates.markReplied.mutationOptions({ onSuccess: () => router.refresh() }));
  if (!since) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <NeedsReplyBadge since={since} />
      <span className="text-xs text-muted-foreground">{formatJstDateTime(since)}〜</span>
      <button
        type="button"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate({ id: candidateId })}
        className="rounded-full border px-2 py-0.5 text-xs whitespace-nowrap hover:bg-muted disabled:opacity-50"
      >
        {mutation.isPending ? "更新中..." : "対応済みにする"}
      </button>
      {mutation.isError && <span className="text-xs text-destructive">更新できませんでした</span>}
    </span>
  );
}

/** 一定間隔で一覧を読み込み直す（LINE で届いたメッセージの「要対応」を反映するため）。画面を見ていないときは止める */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);
  return null;
}
