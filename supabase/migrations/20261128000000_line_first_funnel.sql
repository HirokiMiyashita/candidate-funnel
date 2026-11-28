-- =============================================================================
-- LINE を入口にした導線への変更（2026-11-28 の要件調整）
--   - LP には LINE の友だち追加ボタンだけを置く（電話・LP のフォームは廃止）
--   - 友だち追加の時点で登録者（candidates）を作り、フォーム未回答の人も管理画面で見分ける
--   - フォームは LINE から開く（使い捨てではないリンク用トークンで LINE の人とつなぐ）
--   - フォームの項目は管理画面から変更できる（app_settings）
--   - ステータスは応募ではなく登録者（人）ごとに持つ
--   - LINE でメッセージが届いたら「要対応」にする
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. 登録者: LINE だけで登録された人（氏名・電話番号なし）を許可する
-- -----------------------------------------------------------------------------
alter table public.candidates
  alter column full_name drop not null,
  alter column phone drop not null,
  add column line_display_name text check (char_length(line_display_name) <= 200),
  add column form_answered_at timestamptz,
  add column status_id uuid references public.application_statuses (id) on delete restrict,
  add column status_updated_at timestamptz,
  add column status_updated_by uuid references auth.users (id) on delete set null,
  add column awaiting_reply_since timestamptz,
  add column last_message_at timestamptz;

-- 電話番号か LINE のどちらかで識別できること
alter table public.candidates
  add constraint candidates_identified check (phone is not null or line_user_id is not null);

comment on table public.candidates is
  '転職希望者その人。LINE ユーザー ID（友だち追加の時点で作成）または電話番号で識別する';
comment on column public.candidates.line_display_name is 'LINE の表示名（友だち追加のときに取得）';
comment on column public.candidates.form_answered_at is 'フォームに最初に回答した日時。null = フォーム未回答';
comment on column public.candidates.status_id is '対応状況（管理画面の登録者一覧で変更）';
comment on column public.candidates.awaiting_reply_since is
  'LINE でメッセージが届き、まだ対応していない（要対応）。管理画面で「対応済み」にすると null';
comment on column public.candidates.last_message_at is 'LINE で最後にメッセージが届いた日時';

-- 既存の人: 応募がある = フォームに回答済み。ステータスは最新の応募のもの
update public.candidates c set
  form_answered_at = (select min(a.created_at) from public.applications a where a.candidate_id = c.id),
  status_id = coalesce(
    (select a.status_id from public.applications a where a.candidate_id = c.id order by a.created_at desc limit 1),
    (select s.id from public.application_statuses s where s.is_default limit 1)
  );

alter table public.candidates alter column status_id set not null;
create index candidates_status_id_idx on public.candidates (status_id);
create index candidates_awaiting_reply_idx on public.candidates (awaiting_reply_since) where awaiting_reply_since is not null;

-- 新しい登録者には「初期値」のステータスを付ける（応募と同じ関数を使う）
create trigger candidates_default_status
  before insert on public.candidates
  for each row execute function public.applications_set_default_status();

-- -----------------------------------------------------------------------------
-- 2. 応募: フォームの項目を変えられるよう、固定の項目を任意にし、自由な質問の回答を保存する
--    ステータスは登録者に移したので、応募のステータスは過去の記録として残すだけ
-- -----------------------------------------------------------------------------
alter table public.applications
  alter column full_name drop not null,
  alter column birth_date drop not null,
  alter column phone drop not null,
  alter column prefecture_code drop not null,
  alter column interview_at_1 drop not null,
  alter column interview_at_2 drop not null,
  alter column status_id drop not null,
  add column answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array');

comment on column public.applications.answers is
  'フォームの自由な質問への回答（回答時点の質問文の控え付き）: [{"id","label","type","value"}]';
comment on column public.applications.status_id is '（廃止）以前の応募ごとのステータス。現在は candidates.status_id を使う';

drop trigger applications_default_status on public.applications;

alter table public.applications drop constraint applicants_status_id_fkey;
alter table public.applications
  add constraint applications_status_id_fkey
  foreign key (status_id) references public.application_statuses (id) on delete set null;

alter table public.applications drop constraint applications_channel_check;
alter table public.applications
  add constraint applications_channel_check check (channel in ('lp_form', 'line', 'line_form'));
comment on column public.applications.channel is
  'lp_form: LP のフォーム（廃止） / line: LINE のトークで入力（廃止） / line_form: LINE から開くフォーム';

-- ステータスごとの件数は登録者で数える
create or replace function public.application_status_counts()
returns table (status_id uuid, applications bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.status_id, count(*) from public.candidates c group by c.status_id;
$$;

comment on function public.application_status_counts() is 'ステータスごとの登録者の人数（列名は互換のため applications のまま）';

-- -----------------------------------------------------------------------------
-- 3. LINE の会話の状態: フォーム未回答 / 回答済み だけにする
-- -----------------------------------------------------------------------------
alter table public.line_users drop constraint line_users_state_check;
update public.line_users set state = case when state = 'linked' then 'answered' else 'awaiting_form' end;
alter table public.line_users
  alter column state set default 'awaiting_form',
  add constraint line_users_state_check check (state in ('awaiting_form', 'answered')),
  drop column phone,
  drop column draft,
  drop column phone_attempts,
  drop column link_token_hash,
  drop column link_token_expires_at;

comment on column public.line_users.state is 'awaiting_form: フォーム未回答 / answered: 回答済み';

-- 友だち追加済みで登録者がまだ無い LINE の人を登録者にする
insert into public.candidates (line_user_id, line_linked_at, created_at)
select lu.line_user_id, lu.created_at, lu.created_at
from public.line_users lu
where not lu.is_simulator
  and not exists (select 1 from public.candidates c where c.line_user_id = lu.line_user_id);

update public.line_users lu
  set candidate_id = c.id
  from public.candidates c
  where c.line_user_id = lu.line_user_id and lu.candidate_id is null;

-- -----------------------------------------------------------------------------
-- 4. フォームのリンク用トークン（LINE で送ったリンクから、その LINE の人として回答する）
--    1 人に複数発行してよい（友だち追加時・メッセージへの返信時に送ったリンクがどれも使える）
-- -----------------------------------------------------------------------------
create table public.line_form_tokens (
  token_hash text primary key,
  line_user_id text not null references public.line_users (line_user_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

comment on table public.line_form_tokens is 'LINE で送ったフォームのリンクのトークン（ハッシュのみ保存）';
create index line_form_tokens_line_user_idx on public.line_form_tokens (line_user_id);

alter table public.line_form_tokens enable row level security;
revoke all on public.line_form_tokens from anon, authenticated;
-- 読み書きはサーバー（シークレットキー）のみ

-- -----------------------------------------------------------------------------
-- 5. 管理画面で編集する設定（フォームの項目・LINE で送るフォームのパネル）
-- -----------------------------------------------------------------------------
create table public.app_settings (
  key text primary key check (key in ('entry_form', 'line_form_panel')),
  value jsonb not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.app_settings is
  '管理画面で編集する設定。entry_form: フォームの項目 / line_form_panel: LINE で送るフォームのパネル。行が無ければアプリ側の初期値';

create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon;
create policy "admin members can read app settings"
  on public.app_settings for select to authenticated
  using (public.is_admin_member());
create policy "admin members can insert app settings"
  on public.app_settings for insert to authenticated
  with check (public.is_admin_member());
create policy "admin members can update app settings"
  on public.app_settings for update to authenticated
  using (public.is_admin_member()) with check (public.is_admin_member());

-- -----------------------------------------------------------------------------
-- 6. フォームの保存（LINE から開いたフォーム）
--    - トークンから LINE の人を特定し、その人の情報を更新する
--    - 同じ電話番号の人が LINE 未連携で既にいる（以前の LP のフォームの人）なら、1 人にまとめる
--    - 応募は 1 人につき 1 件（もう一度回答したら上書き）
-- -----------------------------------------------------------------------------
drop function public.register_line_entry(text, text, date, text, smallint, timestamptz, timestamptz);
drop function public.submit_lp_entry(text, text, text, date, text, smallint, timestamptz, timestamptz, uuid, jsonb, text);

create function public.submit_line_form(
  p_token_hash text,
  p_full_name text,
  p_birth_date date,
  p_phone text,
  p_prefecture_code smallint,
  p_interview_at_1 timestamptz,
  p_interview_at_2 timestamptz,
  p_answers jsonb
)
returns table (result text, line_user_id text)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_line_user_id text;
  v_candidate_id uuid;
  v_other_id uuid;
  v_other_line text;
  v_phone text := p_phone;
  v_app_id uuid;
  v_result text;
begin
  select t.line_user_id into v_line_user_id
  from public.line_form_tokens t
  join public.line_users lu on lu.line_user_id = t.line_user_id
  where t.token_hash = p_token_hash and t.expires_at > now() and not lu.is_simulator;

  if v_line_user_id is null then
    return query select 'invalid_token'::text, null::text;
    return;
  end if;

  -- この LINE の人（友だち追加の時点で作られているはず。無ければ作る）
  select c.id into v_candidate_id from public.candidates c where c.line_user_id = v_line_user_id for update;
  if v_candidate_id is null then
    insert into public.candidates (line_user_id, line_linked_at)
    values (v_line_user_id, now())
    returning id into v_candidate_id;
  end if;

  -- 同じ電話番号の別の人
  if v_phone is not null then
    select c.id, c.line_user_id into v_other_id, v_other_line
    from public.candidates c
    where c.phone = v_phone and c.id <> v_candidate_id
    for update;

    if v_other_id is not null then
      if v_other_line is null then
        -- LINE 未連携の人（以前の LP のフォームなど）→ この人にまとめる
        update public.applications set candidate_id = v_candidate_id where candidate_id = v_other_id;
        update public.candidate_notes set candidate_id = v_candidate_id where candidate_id = v_other_id;
        update public.candidates set created_at = least(created_at, (select o.created_at from public.candidates o where o.id = v_other_id))
          where id = v_candidate_id;
        delete from public.candidates where id = v_other_id;
      else
        -- 別の LINE の人の番号 → 人の情報には入れない（応募の控えには残す）
        v_phone := null;
      end if;
    end if;
  end if;

  update public.candidates set
    full_name = coalesce(p_full_name, full_name),
    birth_date = coalesce(p_birth_date, birth_date),
    phone = coalesce(v_phone, phone),
    prefecture_code = coalesce(p_prefecture_code, prefecture_code),
    form_answered_at = coalesce(form_answered_at, now())
  where id = v_candidate_id;

  select a.id into v_app_id
  from public.applications a
  where a.candidate_id = v_candidate_id and a.channel = 'line_form'
  order by a.created_at desc
  limit 1
  for update;

  if v_app_id is not null then
    update public.applications set
      full_name = p_full_name,
      birth_date = p_birth_date,
      phone = p_phone,
      prefecture_code = p_prefecture_code,
      interview_at_1 = p_interview_at_1,
      interview_at_2 = p_interview_at_2,
      answers = coalesce(p_answers, '[]'::jsonb),
      privacy_consented_at = now()
    where id = v_app_id;
    v_result := 'updated';
  else
    insert into public.applications (
      candidate_id, channel,
      full_name, birth_date, phone, prefecture_code,
      interview_at_1, interview_at_2, answers, privacy_consented_at
    ) values (
      v_candidate_id, 'line_form',
      p_full_name, p_birth_date, p_phone, p_prefecture_code,
      p_interview_at_1, p_interview_at_2, coalesce(p_answers, '[]'::jsonb), now()
    );
    v_result := 'created';
  end if;

  update public.line_users set state = 'answered', candidate_id = v_candidate_id
    where line_users.line_user_id = v_line_user_id;

  return query select v_result, v_line_user_id;
end;
$$;

revoke execute on function public.submit_line_form(text, text, date, text, smallint, timestamptz, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_line_form(text, text, date, text, smallint, timestamptz, timestamptz, jsonb)
  to service_role;
