-- 本人用のURLは1人1回まで（登録に使うと used_count = 1 になり、以降は使えない）。
-- 登録した本人は、確認メールのリンクを開いた時点で有効になる。
comment on table public.artist_links is '本人用のURL（初回の登録用リンク）。1つのURLで登録できるのは1人まで';
comment on column public.artist_links.used_count is '登録に使われたら 1。0 のものだけ使える';
