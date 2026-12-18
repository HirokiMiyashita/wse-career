import type { Lever, WorkstreamKey } from "./types";

/**
 * 計画テンプレート（管理者が編集できる）。
 * 進め方の案（先行曲の日程・発売日・告知・公演の日）はコードで作り、
 * どんなタスクを・どの日を基準に・誰が行うか、と予算の目安をテンプレートで決める。
 */

/** 日付の基準 */
export type Anchor = "start" | "approve" | "single" | "firstSingle" | "lastSingle" | "release" | "announce" | "show" | "shoot";
export const ANCHORS: { key: Anchor; label: string; hint: string }[] = [
  { key: "start", label: "計画の開始", hint: "計画を作った日の次の月曜" },
  { key: "approve", label: "共同承認", hint: "開始の11日後" },
  { key: "single", label: "その先行曲の配信", hint: "「先行曲ごと」のタスクだけ" },
  { key: "firstSingle", label: "最初の先行曲の配信", hint: "先行曲がなければ発売日" },
  { key: "lastSingle", label: "最後の先行曲の配信", hint: "先行曲がなければ発売日" },
  { key: "release", label: "発売", hint: "作品の発売日" },
  { key: "announce", label: "告知開始", hint: "ライブの告知を始める日" },
  { key: "show", label: "公演", hint: "ライブ本番の日" },
  { key: "shoot", label: "共通撮影", hint: "最初の先行曲のジャケットと最後の先行曲のMVの両方に間に合う日" },
];

/** タスクを作る条件 */
export type Condition = "always" | "release" | "multiSong" | "soloSingle" | "eachSingle" | "mv" | "live" | "liveOnly";
export const CONDITIONS: { key: Condition; label: string }[] = [
  { key: "always", label: "いつも" },
  { key: "release", label: "作品があるとき" },
  { key: "multiSong", label: "アルバム・EPのとき" },
  { key: "soloSingle", label: "シングル（先行曲なし）のとき" },
  { key: "eachSingle", label: "先行曲ごと" },
  { key: "mv", label: "MVを作るとき" },
  { key: "live", label: "ライブがあるとき" },
  { key: "liveOnly", label: "ライブだけ（作品なし）のとき" },
];

/** 間に合わせる主な予定 */
export type MilestoneRef = "approve" | "single" | "lastSingle" | "release" | "announce" | "show";
export const MILESTONE_REFS: { key: MilestoneRef; label: string }[] = [
  { key: "approve", label: "共同承認" },
  { key: "single", label: "その先行曲の配信" },
  { key: "lastSingle", label: "最後の先行曲の配信" },
  { key: "release", label: "発売" },
  { key: "announce", label: "告知開始" },
  { key: "show", label: "公演" },
];

export type GoalRef = "listeners" | "live" | "money";

export interface TemplateTask {
  /** テンプレート内で一意。前のタスクの指定に使う */
  key: string;
  ws: WorkstreamKey;
  /** {n}=先行曲の番号（①②③） {release}=作品（アルバム・EP・シングル） {show}=公演名 {capacity}=キャパ {songs}=曲数 {mv}=MVが2本なら「（2本）」 */
  title: string;
  when: Condition;
  start: { anchor: Anchor; offset: number };
  due: { anchor: Anchor; offset: number };
  exec: string;
  approver: string;
  trigger: string;
  doneWhen: string;
  affects: string;
  onChange: string;
  note?: string;
  lever?: Lever | null;
  group?: string;
  scope?: "個別協議";
  /** 前のタスク（key）。先行曲ごとのタスク同士は、同じ先行曲のものにつながる */
  deps: string[];
  milestone?: MilestoneRef;
  fixed?: boolean;
  goal?: GoalRef;
}

export type BudgetPer = "fixed" | "song" | "capacity" | "mv";
export const BUDGET_PER: { key: BudgetPer; label: string }[] = [
  { key: "fixed", label: "固定" },
  { key: "song", label: "1曲あたり" },
  { key: "capacity", label: "キャパ1人あたり" },
  { key: "mv", label: "MV1本あたり" },
];

export interface TemplateBudget {
  key: string;
  category: string;
  /** {songs} {mv} が使える */
  item: string;
  when: Condition;
  /** null は「条件未確定」（金額を入れない費目） */
  amount: number | null;
  per: BudgetPer;
}

export interface PlanTemplate {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  tasks: TemplateTask[];
  budget: TemplateBudget[];
  /** ガントチャートの行ごとの色（#RRGGBB）。入っていない行は色なし */
  colors: LaneColors;
}

export type LaneColors = Partial<Record<WorkstreamKey, string>>;

/** 行の色の候補（ステータスの色と区別しやすい、落ち着いた色） */
export const LANE_PALETTE = ["#6366f1", "#0ea5e9", "#14b8a6", "#84cc16", "#f59e0b", "#f97316", "#ec4899", "#a855f7", "#64748b"];

const T = (x: Omit<TemplateTask, "deps"> & { deps?: string[] }): TemplateTask => ({ deps: [], ...x });

/** 標準テンプレート（最初に DB に入れる中身。DB にテンプレートがないときにも使う） */
export const STANDARD_TEMPLATE: Omit<PlanTemplate, "id" | "isDefault"> = {
  name: "標準（作品＋ライブ）",
  description: "アルバム・EP・シングルとワンマン・企画ライブの標準の流れ。企画の種類に応じてタスクを出し分けます。",
  colors: {},
  tasks: [
    // 企画
    T({ key: "purpose", ws: "plan", title: "企画の目的・ターゲット最終確認", when: "always", start: { anchor: "start", offset: 0 }, due: { anchor: "start", offset: 7 }, exec: "joint", approver: "joint", trigger: "案の採用", doneWhen: "企画メモを合意", affects: "全工程", onChange: "方針変更は共同判断" }),
    T({ key: "budget", ws: "plan", title: "予算・役割分担の確定", when: "always", start: { anchor: "start", offset: 3 }, due: { anchor: "start", offset: 10 }, exec: "ws", approver: "joint", trigger: "企画メモ合意", doneWhen: "予算表・担当表を承認", affects: "全工程の発注", onChange: "費目間移動は共同判断", deps: ["purpose"] }),
    T({ key: "approve", ws: "plan", title: "共同承認（企画書）", when: "always", start: { anchor: "approve", offset: 0 }, due: { anchor: "approve", offset: 0 }, exec: "joint", approver: "joint", trigger: "予算・役割確定", doneWhen: "本人＋WSが承認", affects: "実行フェーズ開始", onChange: "—", deps: ["budget"], milestone: "approve" }),
    // 音源
    T({ key: "songs", ws: "audio", title: "収録曲の確定（{songs}）", when: "release", start: { anchor: "start", offset: 0 }, due: { anchor: "start", offset: 21 }, exec: "artist", approver: "joint", trigger: "デモから候補抽出", doneWhen: "収録曲と曲順を確定", affects: "録音・権利確認", onChange: "差し替えは楽曲で記録", goal: "listeners" }),
    T({ key: "beat", ws: "audio", title: "ビート・権利条件の確認", when: "release", start: { anchor: "start", offset: 7 }, due: { anchor: "start", offset: 28 }, exec: "ws", approver: "joint", trigger: "候補ビート選定", doneWhen: "条件・費用・クレジットを記録", affects: "録音・クレジット", onChange: "権利条件の変更は共同判断", deps: ["songs"] }),
    T({ key: "singleRec", ws: "audio", title: "先行曲{n} 録音・MIX・MASTER", when: "eachSingle", start: { anchor: "single", offset: -56 }, due: { anchor: "single", offset: -29 }, exec: "artist", approver: "ws", trigger: "権利条件の確認", doneWhen: "納品用マスター完成", affects: "先行曲{n}の配信登録", onChange: "—", lever: "single", deps: ["beat"], goal: "listeners" }),
    T({ key: "rec", ws: "audio", title: "レコーディング（残りの曲）", when: "multiSong", start: { anchor: "start", offset: 21 }, due: { anchor: "release", offset: -60 }, exec: "artist", approver: "ws", trigger: "権利条件の確認", doneWhen: "全曲のテイク確定", affects: "MIX", onChange: "延期時はMIX・納品を再計算", deps: ["beat"] }),
    T({ key: "mix", ws: "audio", title: "MIX", when: "multiSong", start: { anchor: "release", offset: -59 }, due: { anchor: "release", offset: -44 }, exec: "eng", approver: "artist", trigger: "テイク確定", doneWhen: "全曲のMIX承認", affects: "MASTER", onChange: "—", deps: ["rec"] }),
    T({ key: "master", ws: "audio", title: "MASTER", when: "multiSong", start: { anchor: "release", offset: -43 }, due: { anchor: "release", offset: -37 }, exec: "ms", approver: "artist", trigger: "MIX承認", doneWhen: "マスター完成", affects: "配信登録", onChange: "—", deps: ["mix"] }),
    T({ key: "soloRec", ws: "audio", title: "録音・MIX・MASTER", when: "soloSingle", start: { anchor: "start", offset: 14 }, due: { anchor: "release", offset: -29 }, exec: "artist", approver: "ws", trigger: "権利条件の確認", doneWhen: "納品用マスター完成", affects: "配信登録", onChange: "—", deps: ["beat"], goal: "listeners" }),
    // ビジュアル
    T({ key: "mvPlan", ws: "visual", title: "MV企画・絵コンテ{mv}", when: "mv", start: { anchor: "shoot", offset: -30 }, due: { anchor: "shoot", offset: -7 }, exec: "film", approver: "joint", trigger: "MVの曲を決定", doneWhen: "撮影計画を承認", affects: "共通撮影", onChange: "—", lever: "mv", goal: "listeners" }),
    T({ key: "shoot", ws: "visual", title: "共通撮影：MV＋ジャケット＋宣材写真", when: "mv", start: { anchor: "shoot", offset: 0 }, due: { anchor: "shoot", offset: 0 }, exec: "film", approver: "ws", trigger: "絵コンテの承認", doneWhen: "全素材の撮影完了", affects: "MV編集・ジャケット", onChange: "日程変更時はスタジオ・出演者・告知を確認", note: "まとめて実施：同じ場所・衣装・スタッフで撮影。仕上げと承認は成果物ごとに分ける。", lever: "mv", group: "SHOOT", deps: ["mvPlan"], goal: "listeners" }),
    T({ key: "mvEdit", ws: "visual", title: "MV編集", when: "mv", start: { anchor: "shoot", offset: 1 }, due: { anchor: "lastSingle", offset: -7 }, exec: "film", approver: "joint", trigger: "素材の受領", doneWhen: "MVを承認", affects: "MV公開", onChange: "—", lever: "mv", group: "SHOOT", deps: ["shoot"], milestone: "lastSingle" }),
    T({ key: "jacket", ws: "visual", title: "ジャケット制作", when: "mv", start: { anchor: "shoot", offset: 1 }, due: { anchor: "firstSingle", offset: -30 }, exec: "design", approver: "joint", trigger: "素材の受領", doneWhen: "ジャケットを承認", affects: "配信登録", onChange: "—", group: "SHOOT", deps: ["shoot"] }),
    // 配信
    T({ key: "singleReg", ws: "dist", title: "先行曲{n} 配信登録", when: "eachSingle", start: { anchor: "single", offset: -28 }, due: { anchor: "single", offset: -21 }, exec: "dist", approver: "ws", trigger: "マスター・ジャケット", doneWhen: "登録・審査完了", affects: "公開", onChange: "—", lever: "single", deps: ["singleRec", "jacket"], milestone: "single" }),
    T({ key: "credit", ws: "dist", title: "クレジット・権利情報の確定", when: "release", start: { anchor: "release", offset: -60 }, due: { anchor: "release", offset: -36 }, exec: "acct", approver: "ws", trigger: "参加者の確定", doneWhen: "クレジット表を確定", affects: "配信登録・分配", onChange: "客演追加時は再確認" }),
    T({ key: "releaseReg", ws: "dist", title: "{release}配信登録・納品", when: "release", start: { anchor: "release", offset: -35 }, due: { anchor: "release", offset: -28 }, exec: "dist", approver: "ws", trigger: "マスター・クレジット確定", doneWhen: "登録完了", affects: "{release}発売", onChange: "延期時は納品日を再設定", deps: ["master", "soloRec", "credit", "jacket"], milestone: "release" }),
    // 宣伝
    T({ key: "singlePub", ws: "promo", title: "先行曲{n} 公開・SNS告知（本人投稿）", when: "eachSingle", start: { anchor: "single", offset: 0 }, due: { anchor: "single", offset: 0 }, exec: "artist", approver: "none", trigger: "配信公開", doneWhen: "公開を確認", affects: "—", onChange: "—", lever: "single", deps: ["singleReg"], milestone: "single", fixed: true, goal: "listeners" }),
    T({ key: "pr", ws: "promo", title: "PR・メディア送付", when: "release", start: { anchor: "lastSingle", offset: -14 }, due: { anchor: "release", offset: 7 }, exec: "pr", approver: "ws", trigger: "音源・MVの完成", doneWhen: "送付リスト全件に送付", affects: "—", onChange: "—", lever: "pr", deps: ["mvEdit"], goal: "listeners" }),
    T({ key: "announce", ws: "promo", title: "{show}告知開始", when: "live", start: { anchor: "announce", offset: 0 }, due: { anchor: "announce", offset: 0 }, exec: "ws", approver: "joint", trigger: "会場本契約・券種確定", doneWhen: "告知を公開", affects: "券売", onChange: "延期時は告知文・券売日を再設定", lever: "ticket", deps: ["ticket"], milestone: "announce", fixed: true, goal: "live" }),
    // ライブ
    T({ key: "hold", ws: "live", title: "会場仮押さえ（キャパ{capacity}）", when: "live", start: { anchor: "start", offset: 0 }, due: { anchor: "start", offset: 21 }, exec: "live", approver: "ws", trigger: "案の採用", doneWhen: "仮押さえ確定", affects: "本契約", onChange: "—", lever: "ticket" }),
    T({ key: "contract", ws: "live", title: "会場本契約・キャンセル規定の確認", when: "live", start: { anchor: "approve", offset: 1 }, due: { anchor: "announce", offset: -21 }, exec: "ws", approver: "joint", trigger: "共同承認", doneWhen: "本契約（締結実務は経理・契約担当）", affects: "告知・券売", onChange: "条件変更は共同判断", lever: "ticket", deps: ["hold"], milestone: "announce", goal: "live" }),
    T({ key: "ticket", ws: "live", title: "チケット券種・販売設計", when: "live", start: { anchor: "announce", offset: -35 }, due: { anchor: "announce", offset: -5 }, exec: "live", approver: "ws", trigger: "会場本契約", doneWhen: "券種・価格・販売日を確定", affects: "告知", onChange: "—", lever: "ticket", deps: ["contract"], milestone: "announce", goal: "live" }),
    T({ key: "merch", ws: "live", title: "ライブ物販の企画（個別協議）", when: "live", start: { anchor: "show", offset: -70 }, due: { anchor: "show", offset: -21 }, exec: "artist", approver: "joint", trigger: "告知", doneWhen: "物販の内容・数量を確定", affects: "収支", onChange: "—", note: "グッズ企画・販売の運営はWSの標準業務外。必要性・体制・予算に応じて個別に協議。", lever: "merch", scope: "個別協議", milestone: "show", goal: "money" }),
    T({ key: "setlist", ws: "live", title: "演出・セットリスト", when: "live", start: { anchor: "show", offset: -50 }, due: { anchor: "show", offset: -12 }, exec: "artist", approver: "joint", trigger: "曲の確定", doneWhen: "セットリスト・演出案を確定", affects: "リハーサル", onChange: "—", lever: "show", milestone: "show" }),
    T({ key: "rehearsal", ws: "live", title: "リハーサル", when: "live", start: { anchor: "show", offset: -9 }, due: { anchor: "show", offset: -2 }, exec: "artist", approver: "ws", trigger: "セットリスト確定", doneWhen: "通しリハ完了", affects: "本番", onChange: "—", lever: "show", deps: ["setlist"], milestone: "show" }),
    T({ key: "show", ws: "live", title: "{show} 本番", when: "live", start: { anchor: "show", offset: 0 }, due: { anchor: "show", offset: 0 }, exec: "artist", approver: "none", trigger: "—", doneWhen: "終演", affects: "収支確認", onChange: "—", deps: ["rehearsal"], milestone: "show", fixed: true, goal: "live" }),
    T({ key: "settle", ws: "live", title: "収支の確認（数値は経理から共有）", when: "live", start: { anchor: "show", offset: 1 }, due: { anchor: "show", offset: 28 }, exec: "ws", approver: "joint", trigger: "精算完了の連絡", doneWhen: "収支を記録し振り返りへ", affects: "振り返り", onChange: "—", deps: ["show"], goal: "money" }),
  ],
  budget: [
    { key: "rec", category: "音源", item: "録音（{songs}）", when: "release", amount: 30000, per: "song" },
    { key: "mix", category: "音源", item: "MIX（{songs}）", when: "release", amount: 30000, per: "song" },
    { key: "master", category: "音源", item: "MASTER", when: "release", amount: 12000, per: "song" },
    { key: "shoot", category: "ビジュアル", item: "共通撮影＋MV編集{mv}", when: "mv", amount: 380000, per: "mv" },
    { key: "jacket", category: "ビジュアル", item: "ジャケットデザイン", when: "mv", amount: 80000, per: "fixed" },
    { key: "pr", category: "宣伝", item: "PR・素材", when: "release", amount: 180000, per: "fixed" },
    { key: "dist", category: "配信", item: "外部流通手数料", when: "release", amount: null, per: "fixed" },
    { key: "venue", category: "ライブ", item: "会場費", when: "live", amount: 1000, per: "capacity" },
    { key: "production", category: "ライブ", item: "制作・音響照明", when: "live", amount: 280000, per: "fixed" },
    { key: "staff", category: "ライブ", item: "スタッフ・雑費", when: "live", amount: 160000, per: "fixed" },
    { key: "merch", category: "グッズ", item: "物販製造（個別協議）", when: "live", amount: 150000, per: "fixed" },
    { key: "ads", category: "宣伝", item: "告知・広告素材", when: "liveOnly", amount: 100000, per: "fixed" },
  ],
};
