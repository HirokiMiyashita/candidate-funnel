"use client";

import { useEffect, useState } from "react";
import { LineAddButton } from "./line-add-button";

/**
 * スマホ用の画面下固定バー（LINE の友だち追加）。
 * ファーストビューのボタンが画面外にあるときだけ表示する。
 */
export function MobileEntryBar({
  lineUrl,
  lineLabel,
  lineLoginEnabled = false,
}: {
  lineUrl: string;
  lineLabel: string;
  lineLoginEnabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const target = document.getElementById("hero-cta");
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!entry.isIntersecting));
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-ink/10 bg-white/95 p-3 backdrop-blur transition-transform duration-300 md:hidden ${
        visible ? "translate-y-0" : "pointer-events-none translate-y-full"
      }`}
    >
      <LineAddButton
        lineUrl={lineUrl}
        loginEnabled={lineLoginEnabled}
        placement="sticky_bar"
        tabIndex={visible ? 0 : -1}
        className="flex h-12 items-center justify-center rounded-full bg-line text-base font-bold text-white focus-visible:ring-[3px] focus-visible:ring-line/40 focus-visible:outline-none"
      >
        {lineLabel}
      </LineAddButton>
    </div>
  );
}
