import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";

/** 以前の URL（登録者一覧はダッシュボードのトップに移動） */
export default async function OldCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }
  redirect(params.size ? `${adminPath("/dashboard")}?${params}` : adminPath("/dashboard"));
}
