import { ORPCError } from "@orpc/server";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { adminPath } from "@/lib/admin-path";
import { candidateName } from "@/lib/candidate-display";
import { ageFromBirthDate, formatJstDateTime } from "@/lib/entry/datetime";
import { api } from "@/lib/orpc/server";
import { prefectureName } from "@/lib/prefectures";
import { statusColorClass } from "@/lib/status-colors";
import { CandidatePanel } from "./candidate-panel";
import { ClickableCard, ClickableRow } from "./clickable-row";
import { FilterChip } from "./filter-chip";
import { AutoRefresh, BlockedBadge, NeedsReplyBadge } from "./line-actions";
import { StatusSelect } from "./status-select";

type FormFilter = "answered" | "unanswered";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 登録者一覧（管理画面のトップ）。LINE で友だち追加した人・フォームに回答した人を 1 人ずつ表示する */
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; form?: string; line?: string; reply?: string; candidate?: string }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 100) || undefined;
  const form: FormFilter | undefined =
    params.form === "answered" || params.form === "unanswered" ? params.form : undefined;
  const needsReply = params.reply === "1";
  const blocked = params.line === "blocked";

  // ステータス・一覧・右パネルの詳細は互いに待つ必要がないので、同時に問い合わせる
  const statusParam = params.status && UUID.test(params.status) ? params.status : undefined;
  const listInput = {
    q,
    form,
    statusId: statusParam,
    needsReply: needsReply || undefined,
    blocked: blocked || undefined,
  };
  const [statuses, listResult, detail] = await Promise.all([
    api.statuses.list(),
    api.candidates.list(listInput),
    params.candidate && UUID.test(params.candidate)
      ? api.candidates.detail({ id: params.candidate }).catch((e) => {
          if (e instanceof ORPCError && e.code === "NOT_FOUND") return null;
          throw e;
        })
      : null,
  ]);
  const current = statuses.find((s) => s.id === statusParam);
  // 存在しないステータスが指定されていた場合は「すべて」で取り直す（古いリンクなど。めったに起きない）
  const { candidates, needsReplyCount } =
    statusParam && !current ? await api.candidates.list({ ...listInput, statusId: undefined }) : listResult;
  const options = statuses.map(({ id, name, color }) => ({ id, name, color }));
  const total = statuses.reduce((sum, s) => sum + s.usage, 0);

  // 絞り込みを保ったまま URL を作る
  const basePath = adminPath("/dashboard");
  const buildHref = (next: { status?: string | null; reply?: boolean; candidate?: string }) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (form) p.set("form", form);
    if (blocked) p.set("line", "blocked");
    const st = next.status === undefined ? current?.id : next.status;
    if (st) p.set("status", st);
    if (next.reply ?? needsReply) p.set("reply", "1");
    if (next.candidate) p.set("candidate", next.candidate);
    return p.size ? `${basePath}?${p}` : basePath;
  };
  const listHref = buildHref({});
  const hrefFor = (candidateId: string) => buildHref({ candidate: candidateId });
  const filtered = Boolean(q || form || blocked || current || needsReply);

  return (
    <div className="flex flex-col gap-5">
      <AutoRefresh />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">登録者一覧</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            LINE で友だち追加した人を 1 人ずつ表示します。要対応の人が先頭に並びます（1 分ごとに自動で更新）。
          </p>
        </div>
        <Link href={adminPath("/dashboard/statuses")} className="text-sm underline underline-offset-4">
          ステータスを編集
        </Link>
      </div>

      {/* ステータス・要対応で絞り込み */}
      <nav aria-label="絞り込み" className="flex flex-wrap items-center gap-2">
        <Link
          href={buildHref({ reply: !needsReply })}
          aria-current={needsReply ? "page" : undefined}
          className={
            needsReply
              ? "inline-flex items-center gap-2 rounded-full border border-red-600 bg-red-600 px-3 py-1.5 text-sm font-medium text-white"
              : "inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
          }
        >
          要対応
          <span className="tabular-nums">{needsReplyCount}</span>
        </Link>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <FilterChip href={buildHref({ status: null })} active={!current} label="すべて" count={total} />
        {statuses.map((s) => (
          <FilterChip
            key={s.id}
            href={buildHref({ status: s.id })}
            active={current?.id === s.id}
            label={s.name}
            count={s.usage}
            dotClass={statusColorClass(s.color).dot}
          />
        ))}
      </nav>

      {/* 検索（URL のパラメータで保持） */}
      <form action={basePath} className="flex flex-wrap items-center gap-2">
        {current && <input type="hidden" name="status" value={current.id} />}
        {needsReply && <input type="hidden" name="reply" value="1" />}
        <Input
          name="q"
          defaultValue={q}
          placeholder="名前・LINE の名前・電話番号で検索"
          aria-label="名前・LINE の名前・電話番号で検索"
          className="w-full sm:w-72"
        />
        <NativeSelect name="form" defaultValue={form ?? ""} aria-label="フォームの回答" className="w-auto flex-1 sm:w-44 sm:flex-none">
          <option value="">フォーム: すべて</option>
          <option value="answered">フォーム回答済み</option>
          <option value="unanswered">フォーム未回答</option>
        </NativeSelect>
        <NativeSelect name="line" defaultValue={blocked ? "blocked" : ""} aria-label="LINE のブロック" className="w-auto flex-1 sm:w-40 sm:flex-none">
          <option value="">LINE: すべて</option>
          <option value="blocked">ブロック中のみ</option>
        </NativeSelect>
        <Button type="submit" variant="outline">
          検索
        </Button>
        {filtered && (
          <Link href={basePath} className="text-sm text-muted-foreground underline underline-offset-4">
            条件をクリア
          </Link>
        )}
        <span className="ml-auto text-sm text-muted-foreground">{candidates.length} 人</span>
      </form>

      {candidates.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          {filtered ? "条件に合う登録者はいません。" : "まだ登録者はいません。"}
        </p>
      ) : (
        <>
          {/* スマホ・タブレット: カード */}
          <ul className="flex flex-col divide-y rounded-xl border lg:hidden">
            {candidates.map((c) => {
              const name = candidateName(c);
              return (
                <ClickableCard key={c.id} href={hrefFor(c.id)} selected={detail?.id === c.id}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span className="font-medium">{name}</span>
                        <FormBadge answeredAt={c.formAnsweredAt} />
                        {c.noteCount > 0 && (
                          <span className="rounded-full border px-1.5 py-0.5 text-xs text-muted-foreground">メモ {c.noteCount}</span>
                        )}
                      </p>
                      {c.fullName && c.lineDisplayName && (
                        <p className="text-xs text-muted-foreground">LINE: {c.lineDisplayName}</p>
                      )}
                    </div>
                    <StatusSelect
                      key={`${c.id}:${c.statusId}`}
                      candidateId={c.id}
                      personName={name}
                      statusId={c.statusId}
                      options={options}
                    />
                  </div>
                  {(c.awaitingReplySince || c.lineBlocked) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <NeedsReplyBadge since={c.awaitingReplySince} />
                      <BlockedBadge blocked={c.lineBlocked} />
                    </div>
                  )}
                  <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1">
                    <dt className="text-muted-foreground">電話番号</dt>
                    <dd>
                      {c.phone ? (
                        <a href={`tel:${c.phone}`} className="underline underline-offset-4">
                          {c.phone}
                        </a>
                      ) : (
                        "—"
                      )}
                      {c.prefectureCode && <span className="ml-2 text-muted-foreground">{prefectureName(c.prefectureCode)}</span>}
                      {c.birthDate && <span className="ml-2 text-muted-foreground">{ageFromBirthDate(c.birthDate)} 歳</span>}
                    </dd>
                    <dt className="text-muted-foreground">流入元</dt>
                    <dd className="min-w-0 break-words text-muted-foreground">{c.source?.campaign ?? "—"}</dd>
                    <dt className="text-muted-foreground">登録日</dt>
                    <dd>{formatJstDateTime(c.createdAt)}</dd>
                  </dl>
                </ClickableCard>
              );
            })}
          </ul>

          {/* PC: 表 */}
          <div className="hidden overflow-x-auto rounded-xl border lg:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  {["氏名", "ステータス", "LINE", "フォーム", "電話番号", "年齢", "都道府県", "流入元", "登録日"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => {
                  const name = candidateName(c);
                  return (
                    <ClickableRow key={c.id} href={hrefFor(c.id)} selected={detail?.id === c.id}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="font-medium">{name}</span>
                        {c.noteCount > 0 && (
                          <span className="ml-1.5 rounded-full border px-1.5 py-0.5 text-xs text-muted-foreground">
                            メモ {c.noteCount}
                          </span>
                        )}
                        {c.fullName && c.lineDisplayName && (
                          <span className="block text-xs text-muted-foreground">LINE: {c.lineDisplayName}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <StatusSelect
                          // パネル側で変更したときも最新の値で作り直す
                          key={`${c.id}:${c.statusId}`}
                          candidateId={c.id}
                          personName={name}
                          statusId={c.statusId}
                          options={options}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex flex-wrap items-center gap-2">
                          <NeedsReplyBadge since={c.awaitingReplySince} />
                          <BlockedBadge blocked={c.lineBlocked} />
                          {!c.lineLinked ? (
                            <span className="text-muted-foreground">未連携</span>
                          ) : (
                            !c.awaitingReplySince && !c.lineBlocked && <span className="text-muted-foreground">—</span>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <FormBadge answeredAt={c.formAnsweredAt} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {c.phone ? (
                          <a href={`tel:${c.phone}`} className="underline-offset-4 hover:underline">
                            {c.phone}
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {c.birthDate ? `${ageFromBirthDate(c.birthDate)} 歳` : "—"}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {c.prefectureCode ? prefectureName(c.prefectureCode) : "—"}
                      </td>
                      <td className="max-w-48 truncate px-3 py-2 whitespace-nowrap text-muted-foreground" title={c.source?.campaign}>
                        {c.source?.campaign ?? "—"}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatJstDateTime(c.createdAt)}</td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {detail && <CandidatePanel detail={detail} statuses={options} closeHref={listHref} />}
    </div>
  );
}

function FormBadge({ answeredAt }: { answeredAt: string | null }) {
  return answeredAt ? (
    <span title={`${formatJstDateTime(answeredAt)} に回答`} className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
      回答済み
    </span>
  ) : (
    <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
      フォーム未回答
    </span>
  );
}
