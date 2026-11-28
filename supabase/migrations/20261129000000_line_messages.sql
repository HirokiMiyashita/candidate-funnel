-- =============================================================================
-- LINE のトークの記録（管理画面の右パネルで、やり取りを見て返信する）
--   in : ユーザーから届いたメッセージ（Webhook で保存）
--   out: こちらから送ったメッセージ（自動返信・フォームのお礼・管理画面からの返信）
-- LINE Official Account Manager のチャットで送ったメッセージは Webhook に届かないため記録されない
-- =============================================================================

create table public.line_messages (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates (id) on delete cascade,
  line_user_id text not null,
  direction text not null check (direction in ('in', 'out')),
  -- text / sticker / image / video / audio / file / location / form_panel / unsent（取り消し）/ other
  kind text not null,
  body text check (char_length(body) <= 5000),
  -- 受信: LINE のメッセージ ID（重複保存の防止・取り消しの反映に使う）
  line_message_id text unique,
  -- 受信: 既読を付けるためのトークン（有効期限なし）
  mark_as_read_token text,
  -- 受信: 管理画面から既読を付けた日時
  read_marked_at timestamptz,
  -- 送信: 送った人（null = 自動送信）
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.line_messages is 'LINE のトークの記録（受信・送信）。管理画面の右パネルで表示する';

create index line_messages_candidate_created_idx on public.line_messages (candidate_id, created_at);

alter table public.line_messages enable row level security;
revoke all on public.line_messages from anon;
-- 書き込みはサーバー（シークレットキー）のみ。参照はメンバー
create policy "admin members can read line messages"
  on public.line_messages for select to authenticated
  using (public.is_admin_member());
