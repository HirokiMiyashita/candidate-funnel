import { getLpContent } from "@/lib/lp-content/server";
import { lineLoginConfig } from "@/server/line/login";
import { LandingView } from "./landing-view";

// 一般ユーザー（転職希望者）向け。広告・SNS からの流入先（スマホ中心）。
// LP には LINE の友だち追加ボタンだけを置き、フォームは LINE から開いてもらう。
export default async function LandingPage() {
  const content = await getLpContent();
  return <LandingView content={content} lineLoginEnabled={lineLoginConfig() !== null} />;
}
