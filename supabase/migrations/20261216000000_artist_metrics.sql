-- アーティストの数字の履歴（Chartmetric から週1回と、画面の「いま取り込む」で取り込む）
--
-- 1行 = ある日の1つの数字。metric の種類は src/lib/domain/metrics.ts の METRICS と同じ。
-- キャリアプランの柱の「いま」は自動では変えない（「現在地を更新」で人が確認して保存する）。

create table public.artist_metrics (
  artist_id text not null references public.artists (id) on delete cascade,
  metric text not null,
  date date not null,
  value double precision not null,
  -- Chartmetric が前後の値から推定で埋めた日（実際に取れた値ではない）
  estimated boolean not null default false,
  primary key (artist_id, metric, date)
);

alter table public.artist_metrics enable row level security;
revoke all on public.artist_metrics from anon, authenticated;
grant select, insert, update, delete on public.artist_metrics to authenticated, service_role;

create policy "従業員と本人は数字を読める" on public.artist_metrics for select to authenticated
  using (public.is_employee() or artist_id = public.current_artist_id());
create policy "従業員は数字を追加できる" on public.artist_metrics for insert to authenticated with check (public.is_employee());
create policy "従業員は数字を更新できる" on public.artist_metrics for update to authenticated using (public.is_employee()) with check (public.is_employee());
create policy "従業員は数字を削除できる" on public.artist_metrics for delete to authenticated using (public.is_employee());
