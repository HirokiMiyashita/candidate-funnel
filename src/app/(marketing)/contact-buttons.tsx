import type { LpContent } from "@/lib/lp-content/schema";
import type { TrackPlacement } from "@/lib/tracking/schema";
import { LineAddButton } from "./line-add-button";

/**
 * LINE の友だち追加ボタン。
 * LINE のボタン色は LINE のブランドカラー（#06C755）。
 * ロゴを使う場合は LINE の公式素材とガイドラインに従うこと。
 */
export function ContactButtons({
  contact,
  lineLoginEnabled = false,
  size = "lg",
  placement = "hero",
}: {
  contact: LpContent["contact"];
  /** LINE ログインを経由して流入元を記録する */
  lineLoginEnabled?: boolean;
  size?: "lg" | "sm";
  /** 計測用の設置場所 */
  placement?: TrackPlacement;
}) {
  const height = size === "lg" ? "h-14 text-lg" : "h-12 text-base";

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <LineAddButton
        lineUrl={contact.lineUrl}
        loginEnabled={lineLoginEnabled}
        placement={placement}
        className={`inline-flex ${height} items-center justify-center gap-2.5 rounded-full bg-line px-7 whitespace-nowrap font-bold text-white shadow-[0_6px_0_#04a044] transition-colors hover:bg-[#05b34c] focus-visible:ring-4 focus-visible:ring-line/40 focus-visible:outline-none active:translate-y-1 active:shadow-[0_2px_0_#04a044]`}
      >
        <ChatIcon className="size-6" />
        {contact.lineLabel}
      </LineAddButton>
    </div>
  );
}

export function ChatIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 3C6.48 3 2 6.58 2 11c0 2.62 1.58 4.94 4.02 6.4-.17.98-.62 2.2-1.52 3.1 1.9-.14 3.55-.9 4.62-1.73.92.15 1.88.23 2.88.23 5.52 0 10-3.58 10-8S17.52 3 12 3z" />
    </svg>
  );
}
