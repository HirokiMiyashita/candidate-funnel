# candidate-funnel

広告・SNS から獲得する転職希望者の動線・管理を担うアプリケーション。

## 技術スタック

- Next.js 16（App Router / Turbopack / `src/proxy.ts`）
- oRPC（型安全な API、TanStack Query 連携）
- Supabase（DB・Auth）／ローカルは Supabase CLI
- Tailwind CSS v4 + shadcn/ui（new-york / neutral）

## セットアップ

前提: Node.js 20.9 以上、Docker Desktop（Supabase CLI がコンテナでローカル環境を起動します）

```bash
npm install

# ローカル Supabase を起動（初回はイメージ取得に時間がかかります）
npm run db:start

# 表示された API URL と Publishable key（または anon key）を .env.local に設定
cp .env.example .env.local   # ADMIN_PATH_SEGMENT も設定する

npm run dev
```

| URL | 内容 |
| --- | --- |
| http://localhost:3000 | アプリ |
| http://127.0.0.1:54323 | Supabase Studio |
| http://127.0.0.1:54324 | ローカルのメール受信箱（確認メールはここに届きます） |

## データ構成（public スキーマ）

| テーブル | 内容 |
| --- | --- |
| `candidates` | 転職希望者その人（登録者）。LINE で友だち追加した時点で作られる。LINE ユーザー ID・LINE の表示名・氏名・生年月日・電話番号（重複不可）・都道府県・フォームの回答日時・ステータス・要対応 |
| `applications` | フォームの回答（1 人 1 件。回答し直すと上書き）と、以前の LP のフォームからの応募。面談の希望日時・自由な質問の回答（`answers`）・流入元・入力内容の控え |
| `application_statuses` | ステータスの種類（名前・色・並び順・初期値）。登録者に付ける |
| `line_users` / `line_form_tokens` | LINE の人ごとの状態（フォーム未回答 / 回答済み）と、フォームのリンクのトークン（ハッシュ） |
| `app_settings` | 管理画面で編集する設定（`entry_form`: フォームの項目 / `line_form_panel`: LINE で送るフォームのパネル） |
| `lp_settings` | LP の文言・LINE ボタン（1 行） |
| `lp_events` | LP の計測（訪問・LINE ボタン押下など） |
| `admin_members` | 管理画面のメンバーと権限（オーナー / 管理者 / 一般） |

## 画面構成

| 公開 URL | 認証 | 説明 |
| --- | --- | --- |
| `/` | 不要 | 一般ユーザー（転職希望者）向け LP（`src/app/(marketing)`）。LINE の友だち追加ボタンだけを置く。管理画面への導線は置かない |
| `/form?t=<トークン>` | 不要 | LINE から開くフォーム。トークンでどの LINE の人の回答かを判断する（トークンが無い・期限切れなら LINE への案内） |
| `/<ADMIN_PATH_SEGMENT>/login` | 不要 | 管理画面ログイン。ログイン済みならダッシュボードへ |
| `/<ADMIN_PATH_SEGMENT>/signup` | 不要 | 最初の 1 人の登録（2 人目以降は招待制の案内のみ） |
| `/<ADMIN_PATH_SEGMENT>/set-password` | 必要 | 招待リンクから来た人のパスワード設定 |
| `/<ADMIN_PATH_SEGMENT>/dashboard/**` | 必要 | 社内向けダッシュボード（トップは登録者一覧）。未ログインならログインへ |
| `/<ADMIN_PATH_SEGMENT>/auth/confirm` | — | 招待メールのリンクの戻り先 |
| `/rpc/**` | プロシージャごと | oRPC エンドポイント |
| `/admin/**` | — | 常に 404（内部パス） |

### 管理画面の URL

管理画面は `src/app/admin/**` に置いていますが、外部からは環境変数 `ADMIN_PATH_SEGMENT` で決めたパスでしかアクセスできません。
`src/proxy.ts`（実体は `src/lib/supabase/proxy.ts`）が `/<ADMIN_PATH_SEGMENT>/xxx` を内部の `/admin/xxx` に書き換え、`/admin` への直接アクセスは 404 にします。

- 値はリポジトリに含めず、環境（ローカル・ステージング・本番）ごとに別の値を設定してください。
  生成例: `echo "admin-$(openssl rand -hex 12)"`
- 管理画面内のリンク・リダイレクトは `adminPath("/login")` のように `src/lib/admin-path.ts` を使って組み立てます（サーバー側専用。Client Component で使うと値がブラウザに埋め込まれます）。
- 未設定または 16 文字未満の場合、管理画面には一切アクセスできません。
- URL を隠すのは自動化された総当たりを減らすための補助策です。本番ではあわせて、新規登録の制限（招待制など）、Supabase Auth のレート制限、必要に応じて CAPTCHA・MFA を設定してください。

認証が必要なパスは `src/lib/supabase/proxy.ts` の `PROTECTED_PREFIXES` で管理しています。

## 導線（LP → LINE → フォーム）

```
LP（LINE の友だち追加ボタンだけ）
  → 友だち追加 → 登録者を作る（フォーム未回答。LINE の表示名を保存）
               → あいさつ＋フォームのパネル（Flex Message。リンクは人ごとのトークン付き）
  → フォームに回答 → 登録者の情報を更新・回答を保存 → LINE でお礼（Push API）
  → LINE でメッセージ → 登録者を「要対応」に → 未回答ならパネルをもう一度 / 回答済みなら受付の返信
```

- **フォーム**（`/form`）: 項目は管理画面の「フォームの内容」で編集する（`src/lib/entry-form/config.ts`）。氏名・生年月日・電話番号・都道府県・面談の希望日時はそれぞれ表示・必須・項目名を変えられ、自由な質問（記述・選択）も追加できる。入力チェックは `src/lib/entry-form/submission.ts` をブラウザとサーバーで共用
- **保存のルール**（DB 関数 `public.submit_line_form()`）: リンクのトークンから LINE の人を特定して登録者の情報を更新する。応募は 1 人 1 件で、回答し直すと上書き。同じ電話番号の人が LINE 未連携で既にいる（以前の LP のフォームの人）場合は 1 人にまとめる（応募・メモも移す）。別の LINE の人の電話番号だった場合は人の情報には入れない
- **フォームを送るのは 1 人につき 1 回**: 初めての友だち追加のときだけパネルを送る（`line_users.form_sent_at`）。メッセージが届いても、追加し直しても送り直さない
- **リンクのトークン**: `line_form_tokens`（1 年有効、何度でも開ける。回答の変更にも使える）。期限切れのリンクを開いた人には、LINE のトークで連絡するよう案内する
- **面談の希望日時の範囲**: `src/lib/entry/constants.ts` の `INTERVIEW`（現在: 翌日〜60 日後、10:00〜18:30 開始）
- **ボット対策**: 人間には見えないダミー項目（値が入っていたら保存しない）
- 以前の LP のフォーム（Cookie で再編集）と LINE のトークでの入力・電話番号の照合は廃止した（過去のデータは応募一覧に残る）

## 管理画面のメンバー（招待制）

管理画面は招待制です。Supabase の公開登録（`enable_signup`）は止めてあり、アカウントは招待でのみ作られます。

1. **最初の 1 人**: `/<ADMIN_PATH_SEGMENT>/signup` でメールアドレスを入力 → 届いたメールのリンクからパスワードを設定
2. **2 人目以降**: 管理画面の「メンバー」から招待 → 届いたメールのリンク（`/<ADMIN_PATH_SEGMENT>/auth/confirm`）からパスワードを設定
3. メンバーが 1 人以上いる場合、`/signup` は「招待制です」の案内のみ表示

- **権限の種類**: オーナー（最初に登録した 1 人）／管理者／一般。違いは「メンバー」画面で他のメンバーを削除できるかどうかだけ（オーナー・管理者は可、オーナーは誰からも削除不可）。招待時に管理者か一般を選び、一般の人は「一般」のみ招待可能。オーナーは参加済みの管理者にオーナー権限を譲渡でき、元のオーナーは管理者になる（`public.transfer_admin_ownership()`）
- **アクセス**: `public.admin_members` に登録された人だけが管理画面のデータに触れられます（RLS は `public.is_admin_member()` で判定）。Auth のアカウントがあるだけでは何も見えません
- **招待メール**: `supabase/templates/invite.html`（ローカルは `config.toml` の `[auth.email.template.invite]`）。**本番は Supabase ダッシュボードの Authentication → Emails → Invite user に同じ内容を必ず設定する**（標準の文面のままだとリンクが機能しない）。リンク先の `/auth/confirm` はボタンを押したときに確認する（メールのセキュリティ機能による自動アクセスで 1 回限りのリンクが使われないように）。また、送信元に独自 SMTP を設定すること（標準の送信は回数制限が厳しいため）
- **本番の設定**: Supabase ダッシュボードで「Allow new users to sign up」だけをオフにすること。Email プロバイダー自体はオンのまま（オフにするとログインもできなくなる）。ローカルの `config.toml` では `[auth] enable_signup = false`、`[auth.email] enable_signup = true` が同じ意味

## 登録者一覧・ステータス

管理画面のトップ（`/<ADMIN_PATH_SEGMENT>/dashboard`）は登録者一覧です。1 人 1 行で、要対応の人が先頭に並びます（1 分ごとに自動で読み込み直す）。

- **ステータス**: 登録者（人）ごとに付ける（`candidates.status_id`）。一覧の中で直接変更でき、上部のボタンでステータスごとに絞り込める。種類は「ステータスの編集」で追加・名前変更・色・並び順・削除・初期値の設定ができる（`public.application_statuses`）。新しい登録者には初期値が付く（DB のトリガー）。使われているステータスと初期値は削除できない。最後に変更した日時と変更者を `status_updated_at` / `status_updated_by` に記録
- **フォーム未回答**: 友だち追加したがフォームに回答していない人は「フォーム未回答」と表示し、絞り込める
- **要対応**: LINE でメッセージが届くと `awaiting_reply_since` に日時が入り「要対応」になる。LINE で返信したら「対応済みにする」を押す（LINE Official Account Manager の既読・返信は Messaging API で取得できないため、手動で解除する）
- **ブロック中**: LINE でブロックされた人（`unfollow` イベント → `line_users.followed = false`）に「ブロック中」のバッジを付け、絞り込める。ブロック解除・削除後の追加し直しでは同じ LINE ユーザー ID で `follow` イベントが届くため、同じ登録者のまま（ステータス・メモ・回答も引き継ぐ）バッジが外れる。フォームを送ったことのある人にはパネルを付けず「友だち追加し直し」の文面を送る
- **LINE のトーク**: 詳細パネルで、その人とのやり取りを見て返信できる（`public.line_messages`。数秒ごとに新しいメッセージを確認）。受信は Webhook で、送信（自動返信・フォームのお礼・管理画面からの返信）は送ったときに保存する。LINE Official Account Manager のチャットから送ったメッセージは Webhook に届かないため記録されない（返信は管理画面に統一する）。管理画面からの返信は Push API のため、LINE の月の送信数に含まれる。返信すると要対応が外れる
- **既読**: トークを開いている間、届いたメッセージに自動で既読を付ける（メッセージに付く `markAsReadToken` で `POST /v2/bot/chat/markAsRead`）。LINE Official Account Manager の応答設定で「チャット」をオンにしておく必要がある（オフだと自動で既読になる）。相手がこちらのメッセージを読んだかは Messaging API では取得できない
- **LINE で開く**: その人とのチャットを LINE Official Account Manager で開く（`https://chat.line.biz/<ボットのユーザー ID>/chat/<その人の LINE ユーザー ID>`）。ボットのユーザー ID は `LINE_BOT_USER_ID`、未設定なら Messaging API（`/v2/bot/info`）から取得する
- **詳細パネル**: 行をクリックすると右にパネルが開く（`?candidate=<id>`、Esc で閉じる）。ステータス・LINE・その人の情報・フォームの回答・応募の記録・メモ
- **応募一覧**（`/<ADMIN_PATH_SEGMENT>/dashboard/applications`）: フォームの回答と以前の LP のフォームからの応募を 1 件ずつ表示する記録用の一覧。流入元で絞り込める。メニューの下の方に置いている
- **メモ**: `public.candidate_notes`（人に紐付け、どの応募で書いたかも記録）。メンバーは誰でも追加でき、削除は書いた本人のみ

## LP の文言・LINE ボタンの編集

LP の文言（見出し・説明・よくある質問など）と LINE の友だち追加ボタン（URL・文言・ボタン下の補足）は、管理画面の「LP の内容」（`/<ADMIN_PATH_SEGMENT>/dashboard/lp`）から編集できます。保存すると LP に即時反映されます。

- **保存先**: `public.lp_settings`（1 行のみ、`content` に JSON で保存）。誰でも読み取り可、更新はログイン済みのみ（RLS）
- **初期値**: `src/lib/lp-content/defaults.ts`。DB に未保存、または項目が壊れている場合はその項目だけ初期値を使う。後から追加した項目は、保存済みの内容に無ければ初期値で補う
- **入力検証**: `src/lib/lp-content/schema.ts`（管理画面とサーバーで共用）。項目を増やすときはスキーマ・初期値・LP・編集画面の 4 か所を更新
- **API**: oRPC `lpContent.get`（未ログイン可）/ `lpContent.update`（ログイン必須）

## API（oRPC）

```
src/server/orpc/
  context.ts        リクエストごとのコンテキスト（Supabase クライアント）
  base.ts           publicProcedure / authedProcedure（未ログインは UNAUTHORIZED）
  router.ts         ルーター本体（ここに追加）
  routers/*.ts      機能ごとのプロシージャ
src/app/rpc/[[...rest]]/route.ts   HTTP エンドポイント（/rpc）
src/lib/orpc/server.ts             Server Component / Server Action 用: api.me.get()
src/lib/orpc/client.ts             Client Component 用: useQuery(orpc.health.ping.queryOptions())
```

プロシージャの追加例:

```ts
// src/server/orpc/routers/todos.ts
import { z } from "zod";
import { authedProcedure } from "../base";

export const todosRouter = {
  list: authedProcedure
    .input(z.object({ limit: z.number().int().max(100).default(20) }))
    .handler(async ({ input, context }) => {
      const { data } = await context.supabase.from("todos").select("*").limit(input.limit);
      return data ?? [];
    }),
};
```

`router.ts` に `todos: todosRouter` を追加すれば、`api.todos.list()` / `orpc.todos.list.queryOptions()` で型付きで呼べます。

## メール認証

`supabase/config.toml` の `[auth.email] enable_confirmations = true` により、ローカルでもメール確認が必須です。
管理画面のメンバーは招待制です（下記「管理画面のメンバー」）。ローカルでは招待メールが http://127.0.0.1:54324 に届きます。

## よく使うコマンド

```bash
npm run db:status                 # URL・キーの確認
npm run db:migration:new <name>   # マイグレーション作成（supabase/migrations）
npm run db:migrate                # 未適用のマイグレーションを適用
npm run db:reset                  # DB を作り直してマイグレーション・seed を再適用
npm run db:types                  # DB の型を src/lib/supabase/database.types.ts に生成
npx shadcn@latest add <component> # shadcn/ui コンポーネント追加
```

## 流入元（LINE ログイン）

LP から友だち追加までの間で広告の情報が途切れないよう、LP の「LINE で友だち追加」ボタンから LINE ログインを経由させ、LINE ユーザー ID と LP の流入元（utm など）を結び付けます。

```
LP（utm 付き）→ ボタン → /api/line/login（流入元を Cookie に入れて LINE ログインへ）
  → LINE ログイン（同じ画面で友だち追加も表示: bot_prompt=aggressive）
  → /api/line/login/callback（LINE ユーザー ID を確認し、line_attributions に流入元を保存）
  → 友だち追加の URL へ → 友だち追加 → 登録者に流入元を写す → フォームの回答（応募）にも写す
```

- **環境変数**: `LINE_LOGIN_CHANNEL_ID` / `LINE_LOGIN_CHANNEL_SECRET`。未設定なら、ボタンはこれまでどおり友だち追加の URL を直接開く
- **LINE Developers の設定**: LINE ログインのチャネルを Messaging API のチャネルと**同じプロバイダー**に作る（違うと LINE ユーザー ID が一致しない）。コールバック URL に `https://<ドメイン>/api/line/login/callback` を登録。「リンクされた LINE 公式アカウント」に公式アカウントを設定し、チャネルを公開状態にする
- **記録するもの**: 最初の 1 回の流入元（`line_attributions` → `candidates.utm_*` など）。登録者一覧の「流入元」、応募一覧の流入元で見られる
- **記録できない場合**: ログインを断った・LP のボタンを通らずに友だち追加した（QR コード・検索など）場合は「不明」。どちらの場合も友だち追加はできる

## LINE 連携（自動返信）

流れは「導線（LP → LINE → フォーム）」を参照。

- **Webhook**: `POST /api/line/webhook`（署名を確認）。LINE Developers の Messaging API 設定に `https://<ドメイン>/api/line/webhook` を登録し、Webhook の利用をオン
- **環境変数**: `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`（サーバー専用）。任意で `LINE_BOT_USER_ID`
- **LINE Official Account Manager**: 応答設定の「あいさつメッセージ」「応答メッセージ」はオフ（二重送信を防ぐ）。「チャット」と「Webhook」はオン（チャットがオンでないと管理画面から既読を付けられない）
- **文面の編集**: 管理画面の「LINE の自動返信」。場面ごとの文面（友だち追加・回答直後・友だち追加し直し・営業時間外のメッセージ）と、フォームのパネル（画像の URL・見出し・説明・ボタンの文言）、営業時間を編集できる
- **営業時間**: 曜日ごとの開始・終了（JST）と「祝日は休み」（日本の祝日は `@holiday-jp/holiday_jp` で判定）。メッセージが届いたら、営業時間外だけ自動返信し、営業時間内は自動返信しない（担当者が返信する）。フォームの回答の有無には関係しない。`app_settings` の `business_hours`、判定は `src/lib/business-hours.ts` / `src/server/business-hours.ts`
- **シミュレーター**: 同じ画面の右側。本番と同じ処理で会話を試せる（登録者は作らない。パネルのリンクは本物のトークンではない）。営業時間内・外のどちらとして試すかを選べる
- **送信数**: 返信（Reply API）は無料。フォーム回答直後のお礼は Push API なので、LINE の月の無料メッセージ数に含まれる
- **会話の状態**: `public.line_users`（フォーム未回答 / 回答済み）。文面は `public.line_message_templates`、パネルは `public.app_settings`、場面の定義と初期値は `src/server/line/templates.ts`、流れは `src/server/line/flow.ts`

## マイグレーションの自動適用（GitHub Actions）

- `.github/workflows/supabase-migrate.yml`: `main` に `supabase/migrations/**` の変更がマージされたら本番に `supabase db push` で適用（Actions タブから手動実行も可）
- `.github/workflows/supabase-migrate-check.yml`: プルリクエストで、適用される予定のマイグレーションを確認（`--dry-run`。実際には適用しない）

GitHub の Settings → Environments に `production` を作り、Secret を 1 つ設定してください。

| 種類 | 名前 | 値 |
| --- | --- | --- |
| Secret | `SUPABASE_DB_URL` | 本番 DB の接続文字列（Supabase の「Connect」→「Session pooler」、ポート 5432。パスワード入り） |

- GitHub Actions は IPv6 に対応していないため、Direct connection ではなく Session pooler の URL を使う。Transaction pooler（6543）は使わない
- パスワードに記号が含まれる場合は URL エンコードする
- 適用前に承認を挟みたい場合は、Environment の「Required reviewers」を設定する（確認用の workflow も同じ Environment を使うため、承認待ちになる点に注意）
- 適用されるのはマイグレーションの SQL だけ。認証設定・メールテンプレートは Supabase のダッシュボードで設定する
- 一度本番に適用したマイグレーションファイルは編集しない（変更は新しいマイグレーションを追加する）
