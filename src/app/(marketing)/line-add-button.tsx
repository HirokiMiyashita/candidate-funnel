"use client";

import { getAttribution, getVisitorId } from "@/lib/tracking/client";
import type { TrackPlacement } from "@/lib/tracking/schema";

/**
 * 「LINE で友だち追加」のリンク。
 * LINE ログインが設定されていれば、LP の流入元（utm など）を付けて /api/line/login へ（ログイン → 友だち追加）。
 * 設定が無ければ、友だち追加の URL を新しいタブで開く。
 */
export function LineAddButton({
  lineUrl,
  loginEnabled,
  placement,
  tabIndex,
  className,
  children,
}: {
  lineUrl: string;
  loginEnabled: boolean;
  placement: TrackPlacement;
  tabIndex?: number;
  className?: string;
  children: React.ReactNode;
}) {
  if (!loginEnabled) {
    return (
      <a
        href={lineUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-track="line_click"
        data-track-placement={placement}
        tabIndex={tabIndex}
        className={className}
      >
        {children}
      </a>
    );
  }

  return (
    <a
      // JavaScript が動かない場合もログインは通る（流入元は付かない）
      href="/api/line/login"
      data-track="line_click"
      data-track-placement={placement}
      tabIndex={tabIndex}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        const params = new URLSearchParams({ attr: JSON.stringify(getAttribution()), vid: getVisitorId() });
        // ページではなく Route Handler（LINE ログインへのリダイレクト）なので、ルーターではなくブラウザの通常の遷移で開く
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- 外部（LINE）へリダイレクトする API
        window.location.assign(`/api/line/login?${params}`);
      }}
    >
      {children}
    </a>
  );
}
