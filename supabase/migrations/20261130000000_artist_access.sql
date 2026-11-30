-- アーティスト用の権限
--
-- 従業員：これまで通りすべて読み書きできる
-- アーティスト：自分（members.artist_id）のアーティストに関するデータだけを読める。書き込みはできない
--   本人としての承認は、サーバー側で本人の判断待ちかを確かめてから記録する（approvals.artist_via = 'app'）

create function public.is_employee()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members where id = auth.uid() and kind = 'employee' and status <> 'disabled'
  );
$$;

create function public.current_artist_id()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select artist_id from public.members where id = auth.uid() and kind = 'artist' and status <> 'disabled';
$$;

revoke execute on function public.is_employee() from public, anon;
revoke execute on function public.current_artist_id() from public, anon;
grant execute on function public.is_employee() to authenticated;
grant execute on function public.current_artist_id() to authenticated;

-- 本人の確認を、本人がアプリで承認したか（app）、WSが本人に確認して記録したか（ws）
alter table public.approvals
  add column artist_via text check (artist_via in ('app', 'ws')),
  add column artist_at timestamptz;
update public.approvals set artist_via = 'ws' where artist;

do $$
declare
  t text;
  owner_col text;
begin
  foreach t in array array['artists', 'projects', 'approvals', 'songs', 'deals', 'knowledge'] loop
    owner_col := case when t = 'artists' then 'id' else 'artist_id' end;
    execute format('drop policy "メンバーは読める" on public.%I', t);
    execute format('drop policy "メンバーは追加できる" on public.%I', t);
    execute format('drop policy "メンバーは更新できる" on public.%I', t);
    execute format('drop policy "メンバーは削除できる" on public.%I', t);
    execute format(
      'create policy "従業員と本人は読める" on public.%I for select to authenticated using (public.is_employee() or %I = public.current_artist_id())',
      t, owner_col
    );
    execute format('create policy "従業員は追加できる" on public.%I for insert to authenticated with check (public.is_employee())', t);
    execute format('create policy "従業員は更新できる" on public.%I for update to authenticated using (public.is_employee()) with check (public.is_employee())', t);
    execute format('create policy "従業員は削除できる" on public.%I for delete to authenticated using (public.is_employee())', t);
  end loop;
end;
$$;

-- サーバーの管理用クライアント（service_role）からも読み書きできるようにする
-- （アーティスト本人の承認を、確認したうえで記録・反映するため）
grant select, insert, update, delete on public.artists, public.projects, public.approvals, public.songs, public.deals, public.knowledge to service_role;
grant select, insert, update, delete on public.members, public.invitations to service_role;

/* ---------- 本人用のURL（初回の登録用リンク） ---------- */
-- WS がアーティストごとに発行し、本人がこのURLから表示名・メール・パスワードを決めて登録する。
-- 期限までは何度でも使える（バンドなど複数人で使う場合）。取り消すと使えなくなる。
create table public.artist_links (
  token text primary key,
  artist_id text not null references public.artists (id) on delete cascade,
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  used_count integer not null default 0
);
create index artist_links_artist_id_idx on public.artist_links (artist_id);

alter table public.artist_links enable row level security;
revoke all on public.artist_links from anon, authenticated;
grant select, insert, update on public.artist_links to authenticated;
grant select, insert, update, delete on public.artist_links to service_role;

create policy "従業員は本人用URLを見られる" on public.artist_links for select to authenticated using (public.is_employee());
create policy "従業員は本人用URLを発行できる" on public.artist_links for insert to authenticated with check (public.is_employee() and created_by = auth.uid());
create policy "従業員は本人用URLを取り消せる" on public.artist_links for update to authenticated using (public.is_employee()) with check (public.is_employee());
