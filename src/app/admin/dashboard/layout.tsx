import Link from "next/link";
import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { getAdminSession } from "@/server/admin-auth";
import { SubmitButton } from "@/components/submit-button";
import { MobileNav, NavLinks, type NavItem } from "./admin-nav";
import { signOut } from "./actions";

const APP_TITLE = "candidate-funnel";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { user, isMember } = await getAdminSession();

  // proxy.ts でも保護しているが、念のためサーバー側でも確認する
  if (!user) redirect(adminPath("/login"));

  // ログインできてもメンバー（招待された人）でなければ何も見せない
  if (!isMember) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">このアカウントには管理画面の権限がありません</h1>
        <p className="text-sm text-muted-foreground">利用している方に招待を依頼してください。</p>
        <form action={signOut}>
          <SubmitButton variant="outline" pendingText="ログアウト中...">
            ログアウト
          </SubmitButton>
        </form>
      </div>
    );
  }

  const homeHref = adminPath("/dashboard");
  const navItems: NavItem[] = [
    // よく使う登録者一覧をトップに。応募一覧はあまり使わないので下の方
    { href: homeHref, label: "登録者一覧" },
    { href: adminPath("/dashboard/analytics"), label: "流入分析" },
    { href: adminPath("/dashboard/lp"), label: "LP の内容" },
    { href: adminPath("/dashboard/form"), label: "フォームの内容" },
    { href: adminPath("/dashboard/line"), label: "LINE の自動返信" },
    { href: adminPath("/dashboard/statuses"), label: "ステータスの編集" },
    { href: adminPath("/dashboard/applications"), label: "応募一覧" },
    { href: adminPath("/dashboard/members"), label: "メンバー" },
  ];

  return (
    <div className="flex min-h-svh">
      {/* PC: 左のサイドバー（スマホ・タブレットはヘッダーのメニューボタンから開く） */}
      <aside className="hidden w-60 shrink-0 border-r bg-sidebar p-4 md:sticky md:top-0 md:block md:h-svh md:overflow-y-auto">
        <Link href={homeHref} className="mb-6 block font-semibold">
          {APP_TITLE}
        </Link>
        <NavLinks items={navItems} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b px-4">
          <MobileNav items={navItems} title={APP_TITLE} homeHref={homeHref} />
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{user.email}</span>
          <form action={signOut} className="shrink-0">
            <SubmitButton variant="outline" size="sm" pendingText="ログアウト中...">
              ログアウト
            </SubmitButton>
          </form>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
