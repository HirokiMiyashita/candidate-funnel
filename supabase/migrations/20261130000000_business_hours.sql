-- 営業時間（LINE の自動返信を営業時間外だけ送るため）を app_settings に保存できるようにする
alter table public.app_settings drop constraint app_settings_key_check;
alter table public.app_settings
  add constraint app_settings_key_check check (key in ('entry_form', 'line_form_panel', 'business_hours'));

comment on table public.app_settings is
  '管理画面で編集する設定。entry_form: フォームの項目 / line_form_panel: LINE で送るフォームのパネル / business_hours: 営業時間。行が無ければアプリ側の初期値';

-- 「回答済みの人からのメッセージ」の自動返信は「営業時間外の自動返信」に置き換えた（以前の文面は使わない）
delete from public.line_message_templates where key = 'answered_message';
