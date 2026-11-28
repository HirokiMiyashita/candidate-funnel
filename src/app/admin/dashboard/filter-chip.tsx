import Link from "next/link";
import { cn } from "@/lib/utils";

/** 一覧の上の絞り込みボタン（件数付き） */
export function FilterChip({
  href,
  active,
  label,
  count,
  dotClass,
}: {
  href: string;
  active: boolean;
  label: string;
  count?: number;
  dotClass?: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
        active ? "border-foreground bg-foreground text-background" : "hover:bg-muted",
      )}
    >
      {dotClass && <span className={cn("size-2 rounded-full", dotClass)} />}
      {label}
      {count !== undefined && (
        <span className={cn("tabular-nums", active ? "text-background/70" : "text-muted-foreground")}>{count}</span>
      )}
    </Link>
  );
}
