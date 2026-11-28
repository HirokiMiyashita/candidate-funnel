import { api } from "@/lib/orpc/server";
import { StatusManager } from "./status-manager";

export default async function StatusesPage() {
  const statuses = await api.statuses.list();

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">ステータスの編集</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          登録者（1 人ずつ）の対応状況です。登録者一覧で切り替えます。名前や色を変えると、すでに付いている人の表示も変わります。後工程（面談・企業との面接など）のステータスも自由に追加できます。
        </p>
      </div>
      <StatusManager initial={statuses} />
    </div>
  );
}
