/**
 * アーティストごとの WS の業務範囲を、企画のタスクに当てる。
 * 業務範囲の項目名は管理者が自由に直せるため、項目とタスクを直接は結びつけず、
 * 「同じ種類の業務を指す言葉」がタスクの名前と項目名の両方に入っているかで結びつける。
 */
import { PEOPLE } from "./constants";
import type { ScopeLevel, Task } from "./types";

/** 業務の種類ごとの言葉 */
const TOPICS: string[][] = [
  ["MV", "ジャケット", "アートワーク"],
  ["物販", "グッズ"],
  ["SNS"],
  ["広告", "プロモーション"],
  ["メディア", "プレス"],
  ["請求", "入金", "精算"],
  ["同行"],
  ["ファンクラブ", "コミュニティ"],
  ["営業開拓"],
  ["移動", "宿泊"],
];
const norm = (s: string) => s.normalize("NFKC").toUpperCase();
const has = (text: string, words: string[]) => words.some((w) => norm(text).includes(norm(w)));
const RANK: Record<ScopeLevel, number> = { 提供: 0, 個別協議: 1, 担当外: 2 };

export interface ScopeNote {
  level: "個別協議" | "担当外";
  /** 当たった業務範囲の項目。テンプレートの印だけで出しているときは null */
  item: string | null;
  /** 担当外の業務を、WS が実行することになっている（直す必要がある） */
  conflict: boolean;
}

/** タスクが当たる業務範囲の項目（いちばん厳しい扱いのもの）。当たる項目がなければ null */
export function scopeMatch(title: string, scope: Record<string, ScopeLevel> | null | undefined): { item: string; level: ScopeLevel } | null {
  if (!scope) return null;
  const topics = TOPICS.filter((words) => has(title, words));
  if (!topics.length) return null;
  const hits = Object.entries(scope).filter(([item]) => topics.some((words) => has(item, words)));
  if (!hits.length) return null;
  const [item, level] = hits.reduce((a, b) => (RANK[b[1]] > RANK[a[1]] ? b : a));
  return { item, level };
}

/**
 * タスクに出す業務範囲の注意。
 * 個別協議の業務はいつも出す。担当外の業務は、実行が WS（本人＋WS を含む）になっているときだけ出す
 * （本人や外部が実行するなら、業務範囲どおりで注意は要らない）。
 * 業務範囲に当たる項目がないタスクは、テンプレートで付けた「個別協議」の印をそのまま使う。
 */
export function scopeNote(task: Pick<Task, "title" | "exec" | "scope">, scope: Record<string, ScopeLevel> | null | undefined): ScopeNote | null {
  const m = scopeMatch(task.title, scope);
  if (!m) return task.scope ? { level: "個別協議", item: null, conflict: false } : null;
  if (m.level === "個別協議") return { level: "個別協議", item: m.item, conflict: false };
  const byWs = ["ws", "joint"].includes(PEOPLE[task.exec]?.kind ?? "");
  return m.level === "担当外" && byWs ? { level: "担当外", item: m.item, conflict: true } : null;
}

/** 注意の短い呼び名（タグ用） */
export const scopeNoteLabel = (n: ScopeNote) => (n.level === "担当外" ? "WSの担当外" : "個別協議");
