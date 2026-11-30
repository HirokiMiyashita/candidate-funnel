-- =============================================================================
-- 流入元（広告）の記録: LP の「LINE で友だち追加」から LINE ログインを経由させ、
-- ログインで分かった LINE ユーザー ID と、LP で取った広告の情報（utm など）を結び付ける
--   line_attributions : LINE ユーザー ID ごとの流入元（最初の 1 回。友だち追加より先に記録されることがある）
--   candidates.utm_*  : 登録者の流入元（line_attributions から写す）
--   applications.utm_*: フォームの回答に、登録者の流入元を写す
-- =============================================================================

create table public.line_attributions (
  line_user_id text primary key,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  gclid text,
  fbclid text,
  referrer text,
  landing_url text,
  visitor_id uuid,
  created_at timestamptz not null default now()
);

comment on table public.line_attributions is
  'LINE ログインで分かった LINE ユーザー ID と、LP の流入元（最初の 1 回）。登録者ができたら candidates に写す';

alter table public.line_attributions enable row level security;
revoke all on public.line_attributions from anon;
-- 書き込みはサーバー（シークレットキー）のみ。参照はメンバー
create policy "admin members can read line attributions"
  on public.line_attributions for select to authenticated
  using (public.is_admin_member());

alter table public.candidates
  add column utm_source text,
  add column utm_medium text,
  add column utm_campaign text,
  add column utm_term text,
  add column utm_content text,
  add column gclid text,
  add column fbclid text,
  add column referrer text,
  add column landing_url text,
  add column visitor_id uuid,
  add column attributed_at timestamptz;

comment on column public.candidates.attributed_at is '流入元（utm_* など）を記録した日時。null = 流入元が分からない';

-- 以前の LP のフォームの人: 最初の応募の流入元を写す
update public.candidates c set
  utm_source = a.utm_source, utm_medium = a.utm_medium, utm_campaign = a.utm_campaign,
  utm_term = a.utm_term, utm_content = a.utm_content, gclid = a.gclid, fbclid = a.fbclid,
  referrer = a.referrer, landing_url = a.landing_url, visitor_id = a.visitor_id,
  attributed_at = a.created_at
from (
  select distinct on (candidate_id) *
  from public.applications
  where channel = 'lp_form'
  order by candidate_id, created_at
) a
where a.candidate_id = c.id;

-- LINE ユーザー ID の流入元を、その登録者に写す（まだ流入元が無い登録者だけ。最初の 1 回を残す）
create function public.apply_line_attribution(p_line_user_id text)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.candidates c set
    utm_source = a.utm_source, utm_medium = a.utm_medium, utm_campaign = a.utm_campaign,
    utm_term = a.utm_term, utm_content = a.utm_content, gclid = a.gclid, fbclid = a.fbclid,
    referrer = a.referrer, landing_url = a.landing_url, visitor_id = a.visitor_id,
    attributed_at = a.created_at
  from public.line_attributions a
  where a.line_user_id = p_line_user_id
    and c.line_user_id = p_line_user_id
    and c.attributed_at is null;
$$;

revoke execute on function public.apply_line_attribution(text) from public, anon, authenticated;
grant execute on function public.apply_line_attribution(text) to service_role;

-- フォームの保存: 新しい応募に登録者の流入元を写す（それ以外は 20261128000000 と同じ）
create or replace function public.submit_line_form(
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
    -- 流入元は、LINE ログインのときに記録した登録者の流入元を引き継ぐ
    insert into public.applications (
      candidate_id, channel,
      full_name, birth_date, phone, prefecture_code,
      interview_at_1, interview_at_2, answers, privacy_consented_at,
      utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      gclid, fbclid, referrer, landing_url, visitor_id
    )
    select
      v_candidate_id, 'line_form',
      p_full_name, p_birth_date, p_phone, p_prefecture_code,
      p_interview_at_1, p_interview_at_2, coalesce(p_answers, '[]'::jsonb), now(),
      c.utm_source, c.utm_medium, c.utm_campaign, c.utm_term, c.utm_content,
      c.gclid, c.fbclid, c.referrer, c.landing_url, c.visitor_id
    from public.candidates c
    where c.id = v_candidate_id;
    v_result := 'created';
  end if;

  update public.line_users set state = 'answered', candidate_id = v_candidate_id
    where line_users.line_user_id = v_line_user_id;

  return query select v_result, v_line_user_id;
end;
$$;
