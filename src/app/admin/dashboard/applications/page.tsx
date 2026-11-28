import { ORPCError } from "@orpc/server";
import { adminPath } from "@/lib/admin-path";
import { CHANNEL_LABEL } from "@/lib/application-channel";
import { candidateName } from "@/lib/candidate-display";
import { formatJstDateTime } from "@/lib/entry/datetime";
import { api } from "@/lib/orpc/server";
import { prefectureName } from "@/lib/prefectures";
import { ClickableCard, ClickableRow } from "../clickable-row";
import { StatusSelect } from "../status-select";
import { ApplicationPanel } from "./application-panel";
import { SourceFilter } from "./source-filter";

/** 応募一覧: フォームの回答（と以前の LP のフォームからの応募）を 1 件ずつ。普段は登録者一覧を使う */
export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; application?: string }>;
}) {
  const { source, application } = await searchParams;
  // ステータス・流入元の選択肢・一覧・右パネルの詳細は互いに待つ必要がないので、同時に問い合わせる
  const [statuses, campaigns, listResult, detail] = await Promise.all([
    api.statuses.list(),
    api.applications.campaigns(),
    api.applications.list({ campaign: source && source.length <= 800 ? source : undefined }),
    application && /^[0-9a-f-]{36}$/i.test(application)
      ? api.applications.detail({ id: application }).catch((e) => {
          if (e instanceof ORPCError && e.code === "NOT_FOUND") return null;
          throw e;
        })
      : null,
  ]);
  // 存在しない流入元が指定された場合は「すべて」で取り直す（古いリンクなど。めったに起きない）
  const currentSource = campaigns.find((c) => c.key === source);
  const applications = source && !currentSource ? await api.applications.list({}) : listResult;
  const options = statuses.map(({ id, name, color }) => ({ id, name, color }));
  const basePath = adminPath("/dashboard/applications");

  // 絞り込み（流入元）を保った URL を作る
  const buildHref = (next: { source?: string | null; application?: string }) => {
    const p = new URLSearchParams();
    const so = next.source === undefined ? currentSource?.key : next.source;
    if (so) p.set("source", so);
    if (next.application) p.set("application", next.application);
    return p.size ? `${basePath}?${p}` : basePath;
  };
  const listHref = buildHref({});
  const hrefFor = (applicationId: string) => buildHref({ application: applicationId });
  const sourceHrefs: Record<string, string> = Object.fromEntries([
    ["", buildHref({ source: null })],
    ...campaigns.map((c) => [c.key, buildHref({ source: c.key })]),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">応募一覧</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          フォームの回答と、以前の LP のフォームからの応募の記録です。ステータスはその人（登録者）ごとに変わります。
        </p>
      </div>

      {/* 流入元で絞り込み */}
      <nav aria-label="絞り込み" className="flex flex-wrap items-center gap-2">
        <SourceFilter options={campaigns} value={currentSource?.key} hrefFor={sourceHrefs} />
      </nav>

      {applications.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          {currentSource ? "条件に合う応募はありません。" : "まだ応募はありません。"}
        </p>
      ) : (
        <>
        {/* スマホ・タブレット: カード */}
        <ul className="flex flex-col divide-y rounded-xl border lg:hidden">
          {applications.map((a) => (
            <ClickableCard key={a.id} href={hrefFor(a.id)} selected={detail?.id === a.id}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <span className="font-medium">{candidateName(a.candidate)}</span>
                    {a.candidate.applicationCount > 1 && (
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                        応募 {a.candidate.applicationCount} 件
                      </span>
                    )}
                    {a.candidate.noteCount > 0 && (
                      <span className="rounded-full border px-1.5 py-0.5 text-xs text-muted-foreground">
                        メモ {a.candidate.noteCount}
                      </span>
                    )}
                  </p>
                  {a.input.fullName && a.input.fullName !== a.candidate.fullName && (
                    <p className="text-xs text-muted-foreground">この応募での入力: {a.input.fullName}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {formatJstDateTime(a.createdAt)}（{CHANNEL_LABEL[a.channel]}）
                  </p>
                </div>
                <StatusSelect
                  key={`${a.id}:${a.candidate.statusId}`}
                  candidateId={a.candidate.id}
                  personName={candidateName(a.candidate)}
                  statusId={a.candidate.statusId}
                  options={options}
                />
              </div>
              <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1">
                <dt className="text-muted-foreground">電話番号</dt>
                <dd>
                  {a.candidate.phone ? (
                    <a href={`tel:${a.candidate.phone}`} className="underline underline-offset-4">
                      {a.candidate.phone}
                    </a>
                  ) : (
                    "—"
                  )}
                  {a.candidate.prefectureCode && (
                    <span className="ml-2 text-muted-foreground">{prefectureName(a.candidate.prefectureCode)}</span>
                  )}
                </dd>
                <dt className="text-muted-foreground">第1希望</dt>
                <dd>{a.interviewAt1 ? formatJstDateTime(a.interviewAt1) : "—"}</dd>
                <dt className="text-muted-foreground">第2希望</dt>
                <dd>{a.interviewAt2 ? formatJstDateTime(a.interviewAt2) : "—"}</dd>
                <dt className="text-muted-foreground">流入元</dt>
                <dd className="min-w-0 break-words text-muted-foreground">
                  {[a.utmSource, a.utmMedium, a.utmCampaign].filter(Boolean).join(" / ") || "—"}
                  {a.previousOtherCampaigns.length > 0 && (
                    <span className="mt-1 block w-fit rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">
                      別の広告から再応募
                    </span>
                  )}
                </dd>
              </dl>
              {(a.lineClickedAt || a.telClickedAt || a.candidate.lineLinked) && (
                <ContactClicks
                  lineClickedAt={a.lineClickedAt}
                  telClickedAt={a.telClickedAt}
                  lineLinked={a.candidate.lineLinked}
                />
              )}
            </ClickableCard>
          ))}
        </ul>

        {/* PC: 表 */}
        <div className="hidden overflow-x-auto rounded-xl border lg:block">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {["応募日時", "氏名", "電話番号", "都道府県", "第1希望", "第2希望", "流入元", "LINE・電話", "ステータス"].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {applications.map((a) => (
                <ClickableRow
                  key={a.id}
                  href={hrefFor(a.id)}
                  selected={detail?.id === a.id}
                >
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatJstDateTime(a.createdAt)}
                    <span className="ml-1.5 text-xs text-muted-foreground">{CHANNEL_LABEL[a.channel]}</span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className="font-medium">{candidateName(a.candidate)}</span>
                    {a.candidate.applicationCount > 1 && (
                      <span
                        title="同じ電話番号の人からの応募の件数"
                        className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                      >
                        応募 {a.candidate.applicationCount} 件
                      </span>
                    )}
                    {a.candidate.noteCount > 0 && (
                      <span
                        title="メモの件数"
                        className="ml-1.5 rounded-full border px-1.5 py-0.5 text-xs text-muted-foreground"
                      >
                        メモ {a.candidate.noteCount}
                      </span>
                    )}
                    {a.input.fullName && a.input.fullName !== a.candidate.fullName && (
                      <span className="block text-xs text-muted-foreground">この応募での入力: {a.input.fullName}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {a.candidate.phone ? (
                      <a href={`tel:${a.candidate.phone}`} className="underline-offset-4 hover:underline">
                        {a.candidate.phone}
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {a.candidate.prefectureCode ? prefectureName(a.candidate.prefectureCode) : "—"}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{a.interviewAt1 ? formatJstDateTime(a.interviewAt1) : "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{a.interviewAt2 ? formatJstDateTime(a.interviewAt2) : "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                    {[a.utmSource, a.utmMedium, a.utmCampaign].filter(Boolean).join(" / ") || "—"}
                    {a.previousOtherCampaigns.length > 0 && (
                      <span
                        title={`以前の応募の広告: ${a.previousOtherCampaigns.join("、")}`}
                        className="mt-1 block w-fit rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700"
                      >
                        別の広告から再応募
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <ContactClicks
                      lineClickedAt={a.lineClickedAt}
                      telClickedAt={a.telClickedAt}
                      lineLinked={a.candidate.lineLinked}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <StatusSelect
                      // パネル側で変更したときも最新の値で作り直す
                      key={`${a.id}:${a.candidate.statusId}`}
                      candidateId={a.candidate.id}
                      personName={candidateName(a.candidate)}
                      statusId={a.candidate.statusId}
                      options={options}
                    />
                  </td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {detail && (
        <ApplicationPanel detail={detail} statuses={options} closeHref={listHref} hrefFor={hrefFor} />
      )}
    </div>
  );
}

/** LP で LINE・電話ボタンを押したか（同じブラウザでの記録）と LINE 連携の有無 */
function ContactClicks({
  lineClickedAt,
  telClickedAt,
  lineLinked,
}: {
  lineClickedAt: string | null;
  telClickedAt: string | null;
  /** LINE で電話番号の照合ができている（LINE ユーザー ID が登録済み） */
  lineLinked: boolean;
}) {
  if (!lineClickedAt && !telClickedAt && !lineLinked) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {lineLinked && (
        <span title="LINE で本人確認済み" className="rounded-full bg-[#06c755] px-2 py-0.5 text-xs font-medium text-white">
          LINE 連携済み
        </span>
      )}
      {lineClickedAt && (
        <span
          title={`LINE ボタン: ${formatJstDateTime(lineClickedAt)}`}
          className="rounded-full bg-[#06c755]/10 px-2 py-0.5 text-xs font-medium text-[#05873a]"
        >
          LINE
        </span>
      )}
      {telClickedAt && (
        <span
          title={`電話ボタン: ${formatJstDateTime(telClickedAt)}`}
          className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700"
        >
          電話
        </span>
      )}
    </span>
  );
}
