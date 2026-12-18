-- アーティストを削除したときに、本人のメンバー情報と招待も一緒に消えるようにする
--
-- 企画・判断待ち・楽曲・案件・ナレッジ・本人用のURL・数字の推移は、すでに artists への外部キー（on delete cascade）で消える。
-- members.artist_id と invitations.artist_id には外部キーがなかったので足す。
-- 本人のログインアカウント（auth.users）はサーバーが管理用 API で消す（src/server/orpc/routers/artists.ts の remove）。ここは消し漏れたときの保険。
-- 既存の行に、すでに無いアーティストを指すものがあっても失敗しないよう not valid で足す（これからの削除には効く）。

alter table public.members
  add constraint members_artist_id_fkey foreign key (artist_id) references public.artists (id) on delete cascade not valid;
create index if not exists members_artist_id_idx on public.members (artist_id);

alter table public.invitations
  add constraint invitations_artist_id_fkey foreign key (artist_id) references public.artists (id) on delete cascade not valid;
create index if not exists invitations_artist_id_idx on public.invitations (artist_id);
