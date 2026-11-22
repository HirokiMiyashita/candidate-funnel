"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string };

/** 今いるページのメニューか（応募一覧はトップなので完全一致のみ） */
function isActive(pathname: string, href: string, isRoot: boolean) {
  return isRoot ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/** メニューのリンク一覧（PC のサイドバーとスマホのメニューで共通） */
export function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="管理画面のメニュー" className="flex flex-col gap-1 text-sm">
      {items.map((item, i) => {
        const active = isActive(pathname, item.href, i === 0);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-2 py-2 hover:bg-sidebar-accent md:py-1.5",
              active && "bg-sidebar-accent font-medium",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** スマホ・タブレット用: ヘッダーのボタンで左から開くメニュー */
export function MobileNav({ items, title, homeHref }: { items: NavItem[]; title: string; homeHref: string }) {
  // メニューのリンクを押したとき（onNavigate）に閉じる
  const [open, setOpen] = useState(false);

  // 開いている間は Esc で閉じる・背面をスクロールさせない
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label="メニューを開く"
        aria-expanded={open}
        aria-controls="admin-mobile-nav"
        onClick={() => setOpen(true)}
        className="-ml-2 flex size-9 items-center justify-center rounded-md hover:bg-muted"
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="size-5" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" />
        </svg>
      </button>

      {open && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            id="admin-mobile-nav"
            role="dialog"
            aria-modal="true"
            aria-label="メニュー"
            className="absolute inset-y-0 left-0 flex w-64 max-w-[80%] flex-col gap-4 border-r bg-sidebar p-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <Link href={homeHref} className="font-semibold">
                {title}
              </Link>
              <button
                type="button"
                aria-label="メニューを閉じる"
                onClick={() => setOpen(false)}
                className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="size-4" aria-hidden="true">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>
            <NavLinks items={items} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
