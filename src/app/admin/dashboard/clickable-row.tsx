"use client";

import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/** 行・カードのクリックで右パネルを開く（中のリンク・ボタン・選択欄の操作では開かない） */
function useOpenHandlers(href: string) {
  const router = useRouter();

  function open() {
    router.push(href, { scroll: false });
  }

  return {
    tabIndex: 0,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest("a, button, select, input, textarea")) return;
      open();
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    },
  };
}

/** クリックで右パネルを開く表の行（PC 向け） */
export function ClickableRow({
  href,
  selected,
  children,
}: {
  href: string;
  selected: boolean;
  children: React.ReactNode;
}) {
  const handlers = useOpenHandlers(href);

  return (
    <tr
      {...handlers}
      aria-selected={selected}
      className={cn(
        "cursor-pointer border-t align-top outline-none hover:bg-muted/40 focus-visible:bg-muted/60",
        selected && "bg-muted/70 hover:bg-muted/70",
      )}
    >
      {children}
    </tr>
  );
}

/** クリックで右パネルを開くカード（スマホ向けの一覧） */
export function ClickableCard({
  href,
  selected,
  children,
}: {
  href: string;
  selected: boolean;
  children: React.ReactNode;
}) {
  const handlers = useOpenHandlers(href);

  return (
    <li
      {...handlers}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex cursor-pointer flex-col gap-2 px-4 py-3 text-sm outline-none hover:bg-muted/40 focus-visible:bg-muted/60",
        selected && "bg-muted/70 hover:bg-muted/70",
      )}
    >
      {children}
    </li>
  );
}
