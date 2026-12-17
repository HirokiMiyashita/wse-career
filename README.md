# wse-career

WSE 社内向けの「アーティストのキャリアプランと企画」の管理ツール。
Next.js 16 + Supabase + oRPC + shadcn/ui のスターター（create-nso-stack で作成）の上に実装している。

## WSE Career（アプリ）

マネジメントの本質＝中長期のキャリアプランの設計と伴走、という考え方で、
**キャリアプラン（ゴール・柱・ステップ）→ 企画 → タスク・予算・変更 → 振り返り → キャリアレビュー** を一続きで扱う。

### 画面（ログイン後 `/dashboard` 配下）

| パス | 画面 |
| --- | --- |
| `/dashboard` | ホーム（アーティストの現在地、今週やること、判断待ち、これからの予定） |
| `/dashboard/artists/new` | アーティストを追加（キャリアプラン作成：6ステップ。保存すると下書き） |
| `/dashboard/artists/[id]` | キャリアプラン（目指す姿・柱・ロードマップ・業務範囲） |
| `/dashboard/artists/[id]/portfolio` | ポートフォリオ（何のために音楽をやっているか・核・なりたい姿・キーワード。インタビューから作る） |
| `/dashboard/artists/[id]/numbers` | 数字（Spotify・SNS などの推移、前月比・前年比） |
| `/dashboard/artists/[id]/review` | キャリアレビュー（自動の議題・記録・履歴） |
| `/dashboard/artists/[id]/songs` `/deals` | 楽曲（制作段階・権利の確認状況）／案件 |
| `/dashboard/projects` | 企画一覧 |
| `/dashboard/projects/[id]` | 企画の概要（キャリアでの役割・目標・計画チェック） |
| `/dashboard/projects/[id]/schedule` | スケジュール（ガントチャート） |
| `/dashboard/projects/[id]/tasks` | タスク（ボード／流れ別リスト・詳細の編集。`?task=ID` で詳細を開く） |
| `/dashboard/projects/[id]/budget` `/changes` `/review` | 予算／変更（判定つき）／振り返り |
| `/dashboard/approvals` | 判断待ち（WS の承認＋本人の確認で確定） |
| `/dashboard/knowledge` | ナレッジ |

右下の「AIに相談」は全画面共通。開いている画面（アーティスト・企画）を文脈として回答する。

### 試すときの順番

1. ホーム → CARZ のカード → 柱をクリック（関係する企画だけ強調）
2. NOA（仮）→「AIに相談」→ 2nd EP の進め方の案 → 案を選んで「企画に反映する」→ スケジュール
3. 企画のタスク → カードをドラッグして状態を変える／カードを開いて編集
4. サイドバーの「＋ アーティストを追加」→ サンプルを入力 → 各ステップのAIボタン → 保存 → 判断待ちで確定

### コードの構成

```
src/lib/domain/        型・定数・計算（画面とサーバーで共通。純粋な関数のみ）
  types.ts             キャリアプラン／企画／タスク／予算／変更／判断待ち など
  calc.ts              日付・進み具合・計画チェック・変更の判定
  agenda.ts            キャリアレビューの議題の自動作成
  ai.ts                AI の回答ブロックの型
src/server/repo.ts     業務データの読み書き（Supabase）
src/server/store/      ローカル用サンプルデータ（seed.ts）
src/lib/domain/plan-generator.ts  進め方の案（A/B/C の日程）と、テンプレートから計画を組み立てる処理
src/lib/domain/template.ts        計画テンプレートの型と標準テンプレート
src/server/orpc/routers/
  artists.ts           一覧・取得・作成（下書き）・レビュー記録・構想の追加
  projects.ts          一覧・取得・作成・タスク更新・変更の記録・AI案の反映
  approvals.ts         判断待ち（両方の確認で確定し、元の変更・タスク・プランに反映）
  library.ts           楽曲・案件・ナレッジ
  ai.ts                AI 相談・進め方の案（Claude。渡す社内データは src/server/ai/context.ts）
src/components/app/    共通部品（サイドバー・タブ・パネル・ピル・シート・トースト・AIパネル）
src/components/{home,artist,project,approvals}/   画面ごとの部品
```

### いまの制約と次の一手

- **データは Supabase に保存**（`supabase/migrations/20261123100000_business_data.sql`）。アーティストと企画は中身を jsonb で持ち、`src/server/repo.ts` の `mutateArtist` / `mutateProject` が version を確認して保存する（同時編集の上書きを防ぐ）。
  ローカルのサンプルデータは `supabase/seed.sql`（`npx tsx scripts/generate-seed.ts` で `src/server/store/seed.ts` から生成）。本番には入らない。
- **AIに相談・進め方の案**（`routers/ai.ts`、`src/server/ai/context.ts`）：社内データ（全体の要約＋開いている画面・質問に名前が出たアーティストと企画の詳細）と、直近のやりとりを Claude に渡して答えさせる。従業員だけが使える。進め方の案は、組み立て方（先行曲の本数・間隔・会場の規模など）と理由だけを AI が決め、日付・予算・必要転換率は `optionFromDraft` と計画テンプレートで計算する。AI はデータを書き換えず、反映は画面のボタンからだけ。共同承認に進んだ企画の計画は、案で置き換えられない。
- **Claude を使う読み取り**（`src/server/ai/claude.ts`、モデルは `ANTHROPIC_MODEL`、省略時は `claude-opus-5-5`、`ANTHROPIC_API_KEY` が必要）。結果はどれも「案」で、画面で確認・修正してから保存する。読み取りは従業員だけが使える（`employeeProcedure`）。
  - **予算の内訳**：予算の項目の「明細を読み込む」で、納品後の明細書・請求書（PDF・画像）から内訳（内容・依頼先・金額）を作る。「手で入力」もできる。内訳は `BudgetLine.breakdown` に入り、項目の「▸ 内訳」で開く。振り返りのための記録なので、企画の段階に関係なく保存でき、予算・発注済み・支払済みの金額は変えない。予算画面の右側に、ほかの企画で記録した同じ費目の内訳が出る（次に予算を組むときの参考）。
  - **インタビュー**：アーティストを追加する最初の画面、またはポートフォリオの「インタビューを取り込む」で、インタビュー（貼り付け・PDF・テキスト）から「何のために音楽をやっているか」・ヒアリングメモ・目指す姿の案・ポートフォリオの下書きを作る。「何のために音楽をやっているか」（`CareerPlan.purpose`）は、目指す姿と並べてキャリアプランの画面と本人のページの一番上に出る。ポートフォリオの編集では本人の合意は取り直さない。
- **Chartmetric から月間リスナーを取得**（`src/server/chartmetric.ts`、`CHARTMETRIC_REFRESH_TOKEN` が必要）。「現在地を更新」で、最初に Chartmetric のアーティストを候補から選び（`CareerPlan.chartmetric`）、「最新の値を取得」で月間リスナー・EP/アルバム数・直近1年の曲数を、対応する指標の欄に入れる。確認して「更新する」を押すまで保存しない。指標との対応は `chartmetricValue`（`src/lib/domain/chartmetric.ts`）。1リクエストごとに料金（$0.01〜）がかかるため、従業員だけが使える。
- **柱への反映とリリース前後の変化**（`src/lib/domain/chartmetric.ts`）。「いま取り込む」で最新の値・最近の作品・主な曲の再生数を `CareerPlan.chartmetric` に保存し、柱の「いま」と違う値は反映の候補として出す（人が選んで反映）。リリース前後28日の月間リスナーと再生数の差は「数字」・企画の振り返り・ナレッジに出す。ほかの要因も含むため「効果」とは書かない。計画チェックは、想定リスナーに加えて、いまのリスナー数でも転換率を判定する。
- **振り返り → レビュー → 次の企画**（`src/lib/domain/agenda.ts`）。振り返りを記録した企画は、キャリアレビューで扱うまで議題の先頭に出る（扱った企画は `CareerReview.projects` に残す）。「次の企画を作る」では、前の企画で「次に活かす」と決めたことを見せ、新しい企画の位置づけにも残す。「いまここ」は、ステップの名前（2027–28、2026後半、2027年4月〜 など）から時期を読んで決める（`currentStep`）。
- **次の期間への更新と期限の変更**（`src/lib/domain/plan-period.ts`）。期限の3か月前（`RENEW_MONTHS`）から、ホーム・キャリアプラン・レビューの議題に知らせる。`/dashboard/artists/[id]/next` で、いまのプランの達成判定（コードで計算）と振り返りを書き、次の1〜5年のプランを作る。`CareerPlan.next` に置き、本人とWSの合意（判断待ちの ref `NEXT`）がそろうと `switchPlan` で切り替わる。前のプランは `CareerPlan.past` に残り、終わった企画には `Project.pastPlan` が付く。期限は「プランを見直す」で変えられ（理由が必須、合意を取り直す）、月間リスナーの月ごとの目標も引き直す（`retimePath`）。合意待ちの間に内容を直すと、済んでいた承認も取り直す。
- **リスナーの多い地域・プレイリスト**（`src/lib/domain/audience.ts`）。「いま取り込む」で都市・国ごとのリスナーと、Spotify・Apple Music の編集部・有力なプレイリストも取る（あわせて3リクエスト、各 $0.02）。地域は、都市を都道府県にまとめて順位と割合だけを出す（人数の多くは推定のため、動員には換算しない）。対応表（`PREFECTURES`）にない都市は英語名のまま1行になる。プレイリストは、前のキャリアレビューのあとに見つかったものを次の議題に出す。どちらも「AIに相談」「進め方の案」に渡す。取れなかったときは前の値を残す。
- **数字の推移**（`/dashboard/artists/[id]/numbers`）：Spotify・Instagram・TikTok・YouTube の数字を `artist_metrics` に貯める。月間リスナーと再生数は、日・月・年を切り替えて見る（`src/lib/domain/trends.ts`）。月間リスナーは期間の最後の値（目標の線つき）、再生数はその期間に増えた合計。フォロワーは推移と前月比・前年比。キャリアプランの画面には、月間リスナーの小さなグラフだけを出す。
  - **Spotify の再生数**はアーティスト全体の合計が API にないため、累計の多い15曲と直近1年の新曲（最大5曲）の累計の推移から1日ごとの増加を計算する（`dailyPlays`）。全曲に占める割合を画面に出す。直近2日は反映待ちで少なく出るので除く。**YouTube** は飛び飛びの日があり、間は前後から補って「推定」とする。
  - 取り込みは、アーティストを作ったときの1回と、画面の「いま取り込む」を押したときだけ（定期実行はしない）。毎回すべての期間を取り直す。1回につき1人最大28リクエスト（CARZ で26リクエスト、$0.26）。柱の「いま」は自動では変えない。
- 企画の段階は、企画画面右上のボタンで進める（協議 → 共同承認は判断待ちを作り、本人＋WSの確認で実行中になる）。振り返りを記録すると、結果がキャリアプランの柱の数値とナレッジに反映される。
- **計画テンプレート**（`/dashboard/templates`）：計画を「テンプレートから作る」「AIの案から作る」ときのタスクと予算の雛形。DB（`plan_templates`）に複数持て、管理者が編集・複製・既定の切り替えをできる。タスクは「作る条件（作品があるとき・先行曲ごと・ライブがあるとき など）」と「基準の日（開始・発売・告知・公演・共通撮影など）から何日前後か」で日程が決まる。編集画面では例の計画（ガント）と、全パターン（企画の種類×案A/B/C）の検証結果をその場で確認できる。案A/B/Cの日程の組み方はコード（`buildOptions`）のまま（AI の案は `optionFromDraft`）。
- **共同承認のあとの変更はすべて「変更」に残る**：タスクの追加・削除、予算の増減、目標・収支の前提の変更、日程の変更。重要なもの（固定の予定・予算超過・方針）は判断待ちに上がり、承認がそろうと反映される（費用は予算の費目「変更」に入る）。
- **キャリアプラン**：「現在地を更新」（柱の指標のいま。合意不要）と「プランを見直す」（目指す姿・柱・ステップ。確定済みなら本人＋WSの合意を取り直す）。キャリアレビューから「記録してプランを見直す」で続けて見直せる。
- **承認者に本人が入っているタスク**を「確認待ち」にすると判断待ちに上がり、承認で完了になる。
- **楽曲**は企画にひもづく（`songs.project_id`）。権利の確認が残っている曲は企画の計画チェックに出る。**案件**は段階を進め、「本人と協議」の案件は受諾判断で判断待ちに上がり、承認で実施へ。
- **社内の目安**（告知期間・ライブ転換率・物販購買率）は `app_settings` にあり、管理者がナレッジ画面で更新する。計画チェック・AIの案・プランづくりがこの値を使う。
- **重要な変更**（本人＋WSで判断）は、日数や金額の大きさではなく「何に影響するか」で決める。主な予定（発売・配信・公演・告知など、外や本人に約束した日＝固定）が動く／固定の予定に間に合わなくなる／承認済み予算を超える／契約・権利や企画の方針に関わる、のいずれか（`src/lib/domain/calc.ts` の `isImportantChange`、日程は `src/lib/domain/schedule.ts` の `assessSchedule`）。
- **スケジュールのドラッグ**：棒・主な予定をドラッグで動かせる（右端で期限だけ）。離すと、後ろにつながるタスク（`Task.deps`）を一緒にずらすか選べる。共同承認の前はそのまま反映、承認後は固定に影響しなければ反映して「変更」に記録、影響するなら反映せず判断待ちに上げ、承認がそろった時点で反映する（`Change.patch`）。タスクのつながり・間に合わせる予定（`Task.milestone`）・固定は標準テンプレートが付ける。それ以前に作った企画にはつながりがないため、ずらすのは1本ずつになる。

## 技術スタック

- Next.js 16（App Router / Turbopack / `src/proxy.ts`）
- oRPC（型安全な API、TanStack Query 連携）
- Supabase（DB・Auth）／ローカルは Supabase CLI
- Tailwind CSS v4 + shadcn/ui（new-york / neutral）

## セットアップ

前提: Node.js 20.9 以上、Docker Desktop（Supabase CLI がコンテナでローカル環境を起動します）

```bash
npm install

# ローカル Supabase を起動（初回はイメージ取得に時間がかかります）
npm run db:start

# 表示された API URL と Publishable key（または anon key）を .env.local に設定
cp .env.example .env.local

npm run dev
```

| URL | 内容 |
| --- | --- |
| http://localhost:3000 | アプリ |
| http://127.0.0.1:54323 | Supabase Studio |
| http://127.0.0.1:54324 | ローカルのメール受信箱（確認メールはここに届きます） |

## 画面構成

| パス | 認証 | 説明 |
| --- | --- | --- |
| `/` | 不要 | ログイン済みなら `/dashboard`、未ログインなら `/login` へ移動（`src/app/page.tsx`） |
| `/login` `/signup` | 不要 | 認証画面（`src/app/(auth)`）。ログイン済みなら `/dashboard` へ |
| `/signup/verify` | 不要 | 確認メール送信完了 |
| `/auth/callback` | — | 確認メールのリンクからの戻り先。code をセッションに交換 |
| `/dashboard/**` | 必要 | ダッシュボード。未ログインなら `/login` へ |

| `/rpc/**` | プロシージャごと | oRPC エンドポイント |

認証が必要なパスは `src/lib/supabase/proxy.ts` の `PROTECTED_PREFIXES` で管理しています。

## API（oRPC）

```
src/server/orpc/
  context.ts        リクエストごとのコンテキスト（Supabase クライアント）
  base.ts           publicProcedure / authedProcedure（未ログインは UNAUTHORIZED）
  router.ts         ルーター本体（ここに追加）
  routers/*.ts      機能ごとのプロシージャ
src/app/rpc/[[...rest]]/route.ts   HTTP エンドポイント（/rpc）
src/lib/orpc/server.ts             Server Component / Server Action 用: api.me.get()
src/lib/orpc/client.ts             Client Component 用: useQuery(orpc.health.ping.queryOptions())
```

プロシージャの追加例:

```ts
// src/server/orpc/routers/todos.ts
import { z } from "zod";
import { authedProcedure } from "../base";

export const todosRouter = {
  list: authedProcedure
    .input(z.object({ limit: z.number().int().max(100).default(20) }))
    .handler(async ({ input, context }) => {
      const { data } = await context.supabase.from("todos").select("*").limit(input.limit);
      return data ?? [];
    }),
};
```

`router.ts` に `todos: todosRouter` を追加すれば、`api.todos.list()` / `orpc.todos.list.queryOptions()` で型付きで呼べます。

## メール認証

`supabase/config.toml` の `[auth.email] enable_confirmations = true` により、ローカルでもメール確認が必須です。
登録 → http://127.0.0.1:54324 で確認メールを開く → リンクを踏むとダッシュボードへ遷移します。
（PKCE フローのため、登録したのと同じブラウザでリンクを開いてください）

## メンバーと招待

- 最初に新規登録した人が **管理者（従業員）** になります。以降の新規登録は招待制で、招待のない登録は DB 側（`handle_new_user` トリガー）で拒否されます。
- 管理者は「メンバー」画面（`/dashboard/members`）から、**従業員**か**アーティスト**かを選んで招待します。招待された人はメールのリンクから `/welcome` で表示名とパスワードを設定すると有効になります。
- タスクの **担当**（ステータスを管理する人）に割り当てられるのは従業員だけです。外部パートナーはアプリに入らず、タスクの **実行** に付けるタグ（「外部：映像チーム」など）で表します。
- 招待メールの送信には `SUPABASE_SECRET_KEY`（Secret key／旧 service_role key）が必要です。サーバー専用なので `NEXT_PUBLIC_` を付けないでください。
- テーブルは `members`・`invitations`（`supabase/migrations/20261123000000_members_and_invitations.sql`）。タスクの担当には `members.id` を入れています。

## アーティスト本人の画面

- アーティストとしてログインすると、スマホ向けの本人用ページ（`/me`）が開きます。管理画面（`/dashboard`）には入れません。
- 本人ができるのは、自分のゴール・現在地・予定・企画を見ることと、判断待ちのうち本人の確認が必要なものを「本人として承認」することだけです。
- 権限は DB で制御しています（`supabase/migrations/20261130000000_artist_access.sql`）。アーティストは自分のアーティストのデータだけを読め、書き込みはできません。本人の承認は、サーバーが本人の判断待ちかを確かめてから管理用クライアントで記録します（`approvals.artist_via = 'app'`）。
- **本人用のURL**：アーティストのキャリアプラン画面で「本人用のURLを発行」すると、`/join/<token>` のURLができます（30日間有効・取り消し可・**1人1回まで**）。本人はこのURLから表示名・メール・パスワードを決めて登録し、届いた確認メールのリンクを開くと自分のページに入れます（`/confirmed` で有効化。登録したのと別のブラウザで開いても完了できるよう、確認メールは implicit フローで送る）。確認前にログインしようとすると、ログイン画面から確認メールを送り直せます。メールでの招待は不要です。複数人で使う場合は1人ずつ発行します。

## よく使うコマンド

```bash
npm run db:status                 # URL・キーの確認
npm run db:migration:new <name>   # マイグレーション作成（supabase/migrations）
npm run db:reset                  # DB を作り直してマイグレーション・seed を再適用
npm run db:types                  # DB の型を src/lib/supabase/database.types.ts に生成
npx shadcn@latest add <component> # shadcn/ui コンポーネント追加
```
