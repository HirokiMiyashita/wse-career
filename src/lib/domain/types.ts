/**
 * ドメインの型定義。
 * 「キャリアプラン（ゴール・柱・ステップ）→ 企画 → タスク・予算・変更 → 振り返り → レビュー」
 * の流れをそのまま型にしている。Supabase のテーブルに移すときもこの形を基準にする。
 */

import type { PlaylistEntry, Regions } from "./audience";
import type { LatestNumbers, Release, TrackStat } from "./chartmetric";
import type { ListenersPath } from "./growth";

export type PersonKind = "ws" | "artist" | "ext" | "tbd" | "joint" | "none";
export interface Person {
  key: string;
  name: string;
  org: string;
  kind: PersonKind;
}

export type TaskStatus = "未着手" | "進行中" | "確認待ち" | "完了" | "保留";
export type WorkstreamKey = "plan" | "audio" | "visual" | "dist" | "promo" | "live";
export type PillarKey = "work" | "live" | "fan" | "base";
export type Lever = "single" | "mv" | "pr" | "feat" | "ticket" | "show" | "merch";
export type ScopeLevel = "提供" | "個別協議" | "担当外";

/* ---------- キャリアプラン ---------- */
export interface Kpi {
  label: string;
  /** プラン策定時点の値（進み具合の起点） */
  base: number;
  now: number;
  target: number;
  unit: string;
  /** 「いま」がまだ分からない（base・now は 0 が入っているが、実際の 0 ではない） */
  unset?: boolean;
}
/** Chartmetric の月間リスナー（人数）をそのまま入れられる指標か */
export const isListenersKpi = (k: Pick<Kpi, "label" | "unit">) => k.label.includes("月間リスナー") && k.unit === "人";
export interface Pillar {
  id: PillarKey;
  name: string;
  goal: string;
  kpis: Kpi[];
}
/** ステップの終わりの時点の、柱の指標の目標（どの指標かは柱と指標の名前で引く） */
export interface StepGoal {
  pillar: PillarKey;
  label: string;
  value: number;
}
export interface Step {
  label: string;
  text: string;
  focus: PillarKey[];
  /** この時期の終わりに目指す姿（1・2・3年後など、途中の節目）。最後のステップは持たず、プランの目指す姿を使う */
  vision?: string;
  /** その姿が「何のために音楽をやっているか」とどうつながるか（AI の案の理由） */
  visionWhy?: string;
  /** この時期の終わりの数字の目標。最後のステップは持たず、柱の目標値（期限の目標）を使う */
  goals?: StepGoal[];
}
export interface Idea {
  id: string;
  step: number;
  title: string;
  pillars: PillarKey[];
}
export interface CareerReview {
  date: string;
  kind: string;
  participants: string;
  summary: string;
  decisions: string[];
  nextActions: string[];
  /** このレビューで振り返りを扱った企画 */
  projects?: string[];
}
export interface CareerPlan {
  /** 例: "2029年末" */
  horizon: string;
  years: number;
  vision: string;
  pillars: Pillar[];
  steps: Step[];
  ideas: Idea[];
  nextReview: string;
  reviews: CareerReview[];
  status: "下書き" | "確定";
  scope: Record<string, ScopeLevel> | null;
  memo?: { want: string; worry: string };
  /** 何のために音楽をやっているか（目指す姿と並ぶ、もう一つの目標。インタビューから導き出す） */
  purpose?: string;
  /** 取り込んだインタビューの要約 */
  interview?: Interview;
  /** ポートフォリオ：アーティストとしての核をまとめたもの（自社のブランディングにも使う） */
  portfolio?: Portfolio;
  /** Chartmetric のどのアーティストか（同名の別人がいるため、人が候補から選んだもの） */
  chartmetric?: {
    id: number;
    name: string;
    /** Spotify の再生数を合計した曲数と、全曲の累計再生数に占める割合（%） */
    streams?: { tracks: number; share: number };
    /** 最後に取り込んだときの値（柱の「いま」には、人が確認してから反映する） */
    latest?: LatestNumbers;
    /** 直近の作品（新しい順） */
    releases?: Release[];
    /** 主な曲の再生数 */
    tracks?: TrackStat[];
    /** リスナーの多い都市・国 */
    regions?: Regions;
    /** いま載っている、編集部・有力なプレイリスト（新しい順） */
    playlists?: PlaylistEntry[];
  };
  /** 月間リスナーの目標までの道のり（似たアーティストの伸び方から出した候補のうち、人が選んだもの） */
  listenersPath?: ListenersPath;
  /** 次の期間のプラン（作成中・合意待ち）。合意がそろうまで、いまのプランはそのまま動く */
  next?: NextPlan;
  /** 終わったプラン（新しい順） */
  past?: PastPlan[];
}
/** プランの期間全体の振り返り */
export interface PlanReview {
  good: string[];
  issues: string[];
  next: string[];
}
export interface NextPlan {
  id: string;
  status: "作成中" | "合意待ち";
  savedAt: string;
  startYear: number;
  years: number;
  horizon: string;
  vision: string;
  pillars: Pillar[];
  steps: Step[];
  listenersPath?: ListenersPath;
  /** いまのプランの振り返り */
  review: PlanReview;
  /** 進行中の企画 → 次のプランのステップ */
  carry: Record<string, number>;
  /** 構想中の企画 → 次のプランのステップ（null は引き継がない） */
  ideas: Record<string, number | null>;
}
export interface PastPlan {
  id: string;
  startedAt: string | null;
  closedAt: string;
  horizon: string;
  vision: string;
  /** 終わった時点の値 */
  pillars: Pillar[];
  steps: Step[];
  review: PlanReview;
  /** このプランの間に終わった企画 */
  projects: { id: string; title: string; step: number }[];
}
/** インタビューで本人が直接語っておらず、AI がほかの回答から推測して埋めた項目 */
export interface InterviewInference {
  /** 項目の名前（「人物像」など） */
  label: string;
  /** 何から推測したか */
  basis: string;
  /** 本人に確かめた日（YYYY-MM-DD）。ないあいだは「まだ確かめていない推測」として扱う */
  confirmedAt?: string;
}
/** 公開ページに出る項目のうち、AI の推測のまま本人に確かめていないもの（項目の名前） */
export const PUBLIC_INFERABLE = ["何のために音楽をやっているか", "アーティストとしての核", "人物像", "大切にしていること", "キーワード"];
export const unconfirmedPublic = (interview: Interview | undefined) => (interview?.inferred ?? []).filter((x) => !x.confirmedAt && PUBLIC_INFERABLE.includes(x.label)).map((x) => x.label);
export interface Interview {
  summary: string;
  /** 取り込んだファイル名（貼り付けたときは「貼り付け」） */
  source: string;
  recordedAt: string;
  /** AI が推測で埋めた項目。本人に確かめるために残す */
  inferred?: InterviewInference[];
}
export interface Portfolio {
  /** アーティストとしての核（どんな魂・意義を持って音楽をやっているか） */
  core: string;
  /** なりたい人間像・アーティスト像 */
  persona: string;
  /** 大切にしていること */
  values: string[];
  /** 計画の基盤になるキーワード */
  keywords: string[];
  updatedAt: string;
  /** ページの見た目。AI が本人の言葉から案を出し、人が選んで保存したもの */
  design?: PortfolioDesign;
  /** 外部に公開した日（YYYY-MM-DD）。あるあいだだけ /p/{アーティストのid} で誰でも見られる */
  publishedAt?: string;
  /** Chartmetric から取り込んだものの中で、ポートフォリオに載せる項目（どれも初めはオフ。人が選んだものだけ出す） */
  show?: PortfolioShow;
}
export const PORTFOLIO_SHOW_KEYS = ["listeners", "streams", "releases", "playlists"] as const;
export type PortfolioShow = Partial<Record<(typeof PORTFOLIO_SHOW_KEYS)[number], boolean>>;
export interface PortfolioDesign {
  /** 一番大きく出すキャッチコピー */
  tagline: string;
  /** ヒーローの地の色と差し色（#RRGGBB）。文字の色は地の明るさからコードで決める */
  bg: string;
  accent: string;
  /** 見出しの書体 */
  font: "gothic" | "mincho" | "display";
  /** ヒーローの地の作り */
  hero: "glow" | "flat" | "grid";
  align: "left" | "center";
  /** なぜこの見た目にしたか（マネージャー向けの説明） */
  reason: string;
}
export interface Artist {
  id: string;
  name: string;
  role: string;
  color: string;
  plan: CareerPlan;
}

/* ---------- 企画 ---------- */
export interface Goal {
  id: string;
  label: string;
  now: number | null;
  target: number;
  unit: string;
  due: string;
  basis: string;
  pillar: PillarKey | null;
}
export interface Milestone {
  /** 予定の ID（古いデータにはないので、無い場合は並び順から m0, m1… とみなす） */
  id?: string;
  date: string;
  label: string;
  /** 固定：外や本人に約束した日（発売・配信・公演・告知など）。未設定のときはラベルから判定 */
  fixed?: boolean;
}
export interface Task {
  id: string;
  ws: WorkstreamKey;
  title: string;
  /** 担当：ステータスを管理する従業員（members.id）。アーティストは割り当てない */
  assignee?: string | null;
  /** 実行：実際に手を動かす人・外部パートナーのタグ（PEOPLE のキー） */
  exec: string;
  approver: string;
  start: string;
  due: string;
  status: TaskStatus;
  goals: string[];
  lever: Lever | null;
  /** 着手条件 */
  trigger?: string;
  /** 完了条件 */
  doneWhen?: string;
  /** 影響する仕事 */
  affects?: string;
  /** 変更時の対応 */
  onChange?: string;
  /** 前のタスク（これが終わってから着手する）。日程をずらすときの「後ろにつながるタスク」に使う */
  deps?: string[];
  /** 間に合わせる主な予定の ID（この予定の日までに終える） */
  milestone?: string;
  /** 固定：日程を動かさないタスク（本番・告知など） */
  fixed?: boolean;
  /** まとめて実施（共通撮影など）のグループ */
  group?: string;
  note?: string;
  scope?: "個別協議";
}
export interface BudgetLine {
  category: string;
  item: string;
  plan: number | null;
  committed: number | null;
  paid: number | null;
  /** 内訳（納品後の明細・請求書から作る。振り返りと、次に予算を組むときの参考に使う） */
  breakdown?: BudgetBreakdown;
}
export interface BreakdownItem {
  /** 内容（例：ロケ地使用料、ディレクター費） */
  label: string;
  /** 依頼先・担当者（分からなければ空） */
  vendor: string;
  amount: number;
  note: string;
}
export interface BudgetBreakdown {
  items: BreakdownItem[];
  /** 発行元（制作会社など） */
  issuer: string;
  /** 明細書・請求書の合計（読み取れたとき） */
  total: number | null;
  /** 読み込んだファイル名（手入力のときは空） */
  source: string;
  recordedAt: string;
}
export interface Change {
  id: string;
  date: string;
  title: string;
  type: string;
  areas: string[];
  cost: number;
  days: number;
  judgement: "重要" | "権限内";
  status: "判断待ち" | "調整済み" | "承認済み";
  by: string;
  memo: string;
  /** 日程の変更内容。重要な変更は承認がそろった時点でこの内容を反映する */
  patch?: SchedulePatch;
  /** 目標・収支の前提の変更内容（承認がそろった時点で反映） */
  goalsPatch?: { goals: Goal[]; model: PlanModel };
}
export interface SchedulePatch {
  tasks: { id: string; start: string; due: string }[];
  milestones: { id: string; date: string }[];
}
export interface PlanModel {
  listeners: number;
  conv: number;
  capacity: number;
  price: number;
  merchRate: number;
  merchSpend: number;
  plays: number;
  perPlay: number;
  /** 本人の過去のライブ転換率（%） */
  record?: number;
}
export interface ProjectReview {
  recordedAt: string;
  kpis: { label: string; target: string; result: string; verdict: string }[];
  good: string[];
  issues: string[];
  next: string[];
  careerUpdates: string[];
  /** 収支の目標に入れた結果の合計（円）。収支を入れていなければ無い */
  net?: number;
}
export interface Project {
  id: string;
  artistId: string;
  title: string;
  types: string[];
  linked: string;
  /** 0:構想 1:協議 2:共同承認 3:実行中 4:公開・本番 5:振り返り */
  phase: number;
  period: string;
  purpose: string[];
  goals: Goal[];
  model: PlanModel;
  milestones: Milestone[];
  tasks: Task[];
  budget: BudgetLine[];
  changes: Change[];
  planSource: string | null;
  /** 計画を作ったテンプレート（ガントチャートの行の色に使う）。標準テンプレートや古い企画では無い */
  templateId?: string;
  /** キャリアプランのどのステップの企画か */
  step: number;
  /** 前のプランで終わった企画の、そのプランの id（step はそのプランのステップ） */
  pastPlan?: string;
  pillars: PillarKey[];
  why: string;
  review?: ProjectReview;
}

/* ---------- 横断 ---------- */
export interface Approval {
  id: string;
  kind: "change" | "task" | "deal" | "plan" | "project";
  projectId: string | null;
  artistId: string;
  ref: string;
  title: string;
  reason: string;
  due: string;
  ws: boolean;
  artist: boolean;
  /** 本人の確認の記録方法：本人がアプリで承認（app）／WSが本人に確認して記録（ws） */
  artistVia?: "app" | "ws" | null;
}
export type RightsState = "ok" | "ng" | "na";
export interface Song {
  id?: string;
  /** どの企画の収録候補か */
  projectId?: string | null;
  no: string;
  title: string;
  beat: string;
  stage: number;
  rights: [RightsState, RightsState, RightsState, RightsState];
  memo: string;
}
export interface Deal {
  id: string;
  artistId: string;
  title: string;
  stage: number;
  date: string;
  fee: string;
  next: string;
  sensitive?: boolean;
}
export interface Knowledge {
  projectId: string | null;
  artistId: string;
  title: string;
  date: string;
  metrics: [string, string][];
  learning: string;
}
