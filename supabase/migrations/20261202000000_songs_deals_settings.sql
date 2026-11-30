-- 楽曲を企画にひもづける・社内の目安を設定として持つ
--
-- songs.project_id：どの企画の収録候補か（企画の「楽曲」タブと計画チェックで使う）
-- app_settings：社内の目安（告知期間・ライブ転換率・物販購買率）。管理者が更新し、計画チェック・AIの案・プランづくりが使う

alter table public.songs add column project_id text references public.projects (id) on delete set null;
create index songs_project_id_idx on public.songs (project_id);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select, insert, update on public.app_settings to authenticated;
grant select, insert, update, delete on public.app_settings to service_role;
create policy "従業員は設定を見られる" on public.app_settings for select to authenticated using (public.is_employee());
create policy "管理者は設定を追加できる" on public.app_settings for insert to authenticated with check (public.is_admin());
create policy "管理者は設定を更新できる" on public.app_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values (
  'benchmarks',
  '{"announceWeeksMin": 8, "announceWeeksMax": 10, "convMin": 0.8, "convMax": 1.5, "merchRateMin": 30, "merchRateMax": 38, "note": "SHUN 連続配信・NOA 1st EP の振り返りから"}'
);
