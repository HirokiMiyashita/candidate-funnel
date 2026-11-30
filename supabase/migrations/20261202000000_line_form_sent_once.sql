-- フォームのパネルは 1 人につき 1 回（最初の友だち追加のとき）だけ送る。送ったかどうかを記録する
alter table public.line_users add column form_sent_at timestamptz;

comment on column public.line_users.form_sent_at is 'フォームのパネルを送った日時。値があれば、追加し直し・メッセージでフォームを送り直さない';

-- これまでに送った分: フォームのリンクを最初に発行した日時
update public.line_users lu
  set form_sent_at = t.first_created
  from (select line_user_id, min(created_at) as first_created from public.line_form_tokens group by line_user_id) t
  where t.line_user_id = lu.line_user_id;

-- 「未回答の人からのメッセージ」（フォームの再送）は廃止した
delete from public.line_message_templates where key = 'form_reminder';

-- フォームは送り直さないので、発行済みのリンクの有効期間を 1 年に延ばす
update public.line_form_tokens set expires_at = greatest(expires_at, created_at + interval '1 year');
