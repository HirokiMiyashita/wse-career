import { DEFAULT_BENCHMARKS, type Benchmarks } from "./constants";
import type { Audience } from "./chartmetric";
import type { Change, Kpi, Pillar, Project, Step, Task } from "./types";

/* ---------- 日付（"YYYY-MM-DD" 文字列で扱う） ---------- */
export function parseDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}
export function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function addDays(s: string, n: number) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function diffDays(a: string, b: string) {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 864e5);
}
/** 今日（日本時間） */
export function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
}
export const md = (s: string) => {
  const d = parseDate(s);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
export const ymd = (s: string) => {
  const d = parseDate(s);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
export const weekday = (s: string) => "日月火水木金土"[parseDate(s).getDay()];

/* ---------- 数値 ---------- */
export const fmt = (n: number) => Math.round(n).toLocaleString("ja-JP");
export const yen = (n: number) => `${n < 0 ? "−" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
export const man = (n: number) =>
  `${n < 0 ? "−" : ""}${(Math.abs(n) / 10000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万円`;

/* ---------- タスク・企画 ---------- */
export const isLate = (t: Task, now: string) => t.status !== "完了" && parseDate(t.due) < parseDate(now);
export const progress = (p: Project) =>
  p.tasks.length ? Math.round((p.tasks.filter((t) => t.status === "完了").length / p.tasks.length) * 100) : 0;
export const budgetSum = (p: Project, key: "plan" | "committed" | "paid") =>
  p.budget.reduce((s, b) => s + (b[key] ?? 0), 0);
/** 予定のうち、まだ意味のあるもの（共同承認が済んだ企画の「共同承認」は除く） */
export const openMilestones = (p: Project) => p.milestones.filter((m) => !(p.phase >= 3 && m.label === "共同承認"));
export const nextMilestone = (p: Project, now: string) =>
  [...openMilestones(p)].sort((a, b) => a.date.localeCompare(b.date)).find((m) => m.date >= now) ?? null;

/** タスクの必要情報（業務フロー08の8項目） */
export function taskInfo(t: Task) {
  const fields: [string, string | undefined][] = [
    ["何をする", t.title],
    ["担当", t.assignee ?? undefined],
    ["誰が承認", t.approver],
    ["着手条件", t.trigger],
    ["期限", t.due],
    ["完了条件", t.doneWhen],
    ["影響する仕事", t.affects],
    ["変更時の対応", t.onChange],
  ];
  const missing = fields.filter(([, v]) => !v).length;
  return { filled: 8 - missing, missing };
}

/* ---------- キャリア ---------- */
/** 起点と目標が同じ（収支 ±0 以上など、いまの状態を保つ目標） */
const isKeep = (k: Kpi) => k.target === k.base;
export const kpiProgress = (k: Kpi) => {
  if (k.unset) return 0;
  if (isKeep(k)) return k.now >= k.target ? 1 : 0;
  return Math.max(0, Math.min(1, (k.now - k.base) / (k.target - k.base)));
};
/** 指標の平均。保てている「保つ目標」は、進んだように見えてしまうので平均に入れない（下回ったら 0% として入れる） */
export const pillarProgress = (p: Pillar) => {
  const moving = p.kpis.filter((k) => !isKeep(k) || kpiProgress(k) === 0);
  if (!moving.length) return p.kpis.length ? 1 : 0;
  return moving.reduce((s, k) => s + kpiProgress(k), 0) / moving.length;
};
/** 指標の「いま」に実際の値を入れる。初めて分かった値なら、進み具合の起点にもする */
export function setKpiNow(k: Kpi, value: number) {
  if (k.unset) {
    k.base = value;
    delete k.unset;
  }
  k.now = value;
}
/** ステップの始まりの日。「2028」「2027–28」「2026後半」「2026年4月〜」のような名前から読む。読めなければ null */
export function stepStart(label: string): string | null {
  const m = label.normalize("NFKC").match(/(20\d{2})年?\s*(?:(後半)|(\d{1,2})月)?/);
  if (!m) return null;
  return `${m[1]}-${m[2] ? "07" : (m[3] ?? "1").padStart(2, "0")}-01`;
}
/** いまの時期にあたるステップ。始まっているもののうち最後のもの（どれも始まっていない・読めないときは最初） */
export function currentStep(steps: Step[], now: string): number {
  return Math.max(0, steps.findLastIndex((s) => {
    const start = stepStart(s.label);
    return start !== null && start <= now;
  }));
}
export const formatKpi = (v: number, unit: string) => (unit === "万円" ? `${v > 0 ? "+" : ""}${v}万円` : `${fmt(v)}${unit}`);
/** 指標の「いま」の表示 */
export const formatNow = (k: Pick<Kpi, "now" | "unit" | "unset">) => (k.unset ? "未入力" : formatKpi(k.now, k.unit));

/* ---------- 計画の妥当性（聴く人 → ライブに来る人 → 売上・費用） ---------- */
export type FeasibilityLevel = "ok" | "mid" | "ng";
export const FEASIBILITY_LABEL: Record<FeasibilityLevel, string> = { ok: "余裕あり", mid: "実績範囲内", ng: "要見直し" };
/** 満員に必要な転換率が、社内実績の幅のどこにあるか */
export function feasibility(requiredPct: number, bm: Benchmarks = DEFAULT_BENCHMARKS): FeasibilityLevel {
  const mid = (bm.convMin + bm.convMax) / 2;
  return requiredPct <= mid ? "ok" : requiredPct <= bm.convMax ? "mid" : "ng";
}
export function calcModel(p: Project, bm: Benchmarks = DEFAULT_BENCHMARKS) {
  const m = p.model;
  const total = budgetSum(p, "plan");
  const liveCost = p.budget
    .filter((b) => b.category === "ライブ" || b.category === "グッズ")
    .reduce((s, b) => s + (b.plan ?? 0), 0);
  const attendance = m.capacity ? Math.min(m.capacity, Math.round((m.listeners * m.conv) / 100)) : 0;
  const required = m.capacity && m.listeners ? (m.capacity / m.listeners) * 100 : 0;
  const ticket = attendance * m.price;
  const merch = (attendance * m.merchRate * m.merchSpend) / 100;
  const stream = m.plays * m.perPlay;
  const revenue = ticket + merch + stream;
  return {
    total,
    liveCost,
    attendance,
    required,
    revenue,
    ticket,
    merch,
    net: revenue - total,
    liveNet: ticket + merch - liveCost,
    level: feasibility(required, bm),
  };
}

/** 計画チェック（概要タブ）。audience を渡すと、いまのリスナー数のままだった場合も確かめる */
export function planChecks(p: Project, now: string, bm: Benchmarks = DEFAULT_BENCHMARKS, audience: Audience | null = null): { level: "ok" | "wa" | "ng"; text: string }[] {
  const out: { level: "ok" | "wa" | "ng"; text: string }[] = [];
  if (p.tasks.length) {
    const late = p.tasks.filter((t) => isLate(t, now));
    out.push(
      late.length
        ? { level: "ng", text: `遅れているタスクが${late.length}件（${late.map((t) => t.title).join("、")}）` }
        : { level: "ok", text: "遅れているタスクはありません" },
    );
    const unassigned = p.tasks.filter((t) => !t.assignee && t.status !== "完了");
    if (unassigned.length)
      out.push({
        level: "wa",
        text: `担当（従業員）が未割り当てのタスクが${unassigned.length}件（${unassigned.slice(0, 3).map((t) => t.title).join("、")}${unassigned.length > 3 ? " ほか" : ""}）`,
      });
    const announce = p.milestones.find((m) => /告知|発表/.test(m.label));
    const show = p.milestones.find((m) => /ワンマン$|パーティー/.test(m.label));
    if (announce && show) {
      const weeks = Math.round(diffDays(announce.date, show.date) / 7);
      out.push({ level: weeks >= bm.announceWeeksMin ? "ok" : "wa", text: `告知から本番まで${weeks}週間（社内の目安は${bm.announceWeeksMin}〜${bm.announceWeeksMax}週）` });
    }
  }
  if (p.model.capacity) {
    const c = calcModel(p, bm);
    out.push({
      level: c.level === "ng" ? "ng" : "ok",
      text: `満員に必要なライブ転換率 ${c.required.toFixed(2)}%（想定リスナー${fmt(p.model.listeners)}人。社内実績 ${bm.convMin}〜${bm.convMax}%：${FEASIBILITY_LABEL[c.level]}）`,
    });
    if (audience && audience.value > 0 && audience.value < p.model.listeners && p.phase < 5) {
      const pct = (p.model.capacity / audience.value) * 100;
      const level = feasibility(pct, bm);
      out.push({
        level: level === "ng" ? "wa" : "ok",
        text: `いまのリスナー${fmt(audience.value)}人${audience.date ? `（${md(audience.date)}時点）` : ""}のままなら、満員に必要な転換率は${pct.toFixed(2)}%（${FEASIBILITY_LABEL[level]}）`,
      });
    }
  }
  if (audience?.falling && p.phase < 5) out.push({ level: "wa", text: `月間リスナーが${audience.falling.months}か月続けて減っています（${fmt(audience.falling.from)}人 → ${fmt(audience.value)}人）` });
  return out;
}

/** 変更が「本人＋WSで判断」になるか（業務フロー02-④。基準値は仮） */
/**
 * 重要な変更（本人＋WSで判断）か。日数や金額の大きさではなく「何に影響するか」で決める。
 *   - 主な予定（発売日・公演日・告知など、外や本人に約束した日）が動く
 *   - 承認済みの予算を超える
 *   - 契約・権利の条件、企画の方針（追加・差し替え・中止・統合）に関わる
 * 日程のドラッグは src/lib/domain/schedule.ts の assessSchedule で同じ考え方で判定する。
 */
export function isImportantChange(p: Project, c: Pick<Change, "areas" | "cost" | "days">) {
  return (
    c.areas.some((a) => /権利|契約|主な予定|方針/.test(a)) ||
    (c.cost > 0 && budgetSum(p, "committed") + c.cost > budgetSum(p, "plan"))
  );
}
