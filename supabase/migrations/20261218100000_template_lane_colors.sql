-- 計画テンプレートに、ガントチャートの行（企画・音源・ビジュアル・配信・宣伝・ライブ）ごとの色を持たせる
-- 形は { "plan": "#6366f1", "audio": "#0ea5e9", ... }。入っていない行は色なし（灰色）で表示する。
alter table public.plan_templates add column colors jsonb not null default '{}';
