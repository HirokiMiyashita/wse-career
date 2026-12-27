/**
 * 企画の振り返りで記録した収支を、柱の「年間の活動収支」に繋げる。
 * 出すのは案で、反映するかは人が決める（企画に入っていない収入・支出は含まれないため）。
 */
import { addDays, fmt, formatKpi, formatNow } from "./calc";
import type { KpiUpdate } from "./chartmetric";
import type { CareerPlan, Kpi, Project, ProjectReview } from "./types";

/** 柱の指標が、活動収支（万円）か */
export const isMoneyKpi = (k: Pick<Kpi, "label" | "unit">) => k.unit === "万円" && k.label.includes("収支");

/** 振り返りで記録した企画の収支（円）。収支の結果を入れていなければ null */
export function reviewNet(r: ProjectReview | undefined): number | null {
  if (!r) return null;
  if (typeof r.net === "number") return r.net;
  // net を持たない古い振り返りは、収支の目標（±0以上）の結果の表示から読む
  const nums = r.kpis.filter((k) => k.target === "±0以上" && k.result !== "未入力").map((k) => Number(k.result.replace(/[^\d.-]/g, "")));
  return nums.length && nums.every(Number.isFinite) ? nums.reduce((a, b) => a + b, 0) : null;
}

const man = (yen: number) => Math.round(yen / 1000) / 10;

/**
 * 直近1年に振り返りを記録した企画の収支の合計を、活動収支の指標の案として出す。
 * 収支を記録した企画が1つもないとき・合計が「いま」と同じときは出さない。
 */
export function moneyUpdates(artistId: string, plan: CareerPlan, projects: Project[], now: string): KpiUpdate[] {
  const pillar = plan.pillars.find((p) => p.kpis.some(isMoneyKpi));
  const kpi = pillar?.kpis.find(isMoneyKpi);
  if (!pillar || !kpi) return [];
  const since = addDays(now, -365);
  const recent = projects.filter((p) => p.artistId === artistId && p.review && p.review.recordedAt > since).sort((a, b) => b.review!.recordedAt.localeCompare(a.review!.recordedAt));
  const rows = recent.map((p) => ({ title: p.title, net: reviewNet(p.review) }));
  const withNet = rows.filter((r): r is { title: string; net: number } => r.net !== null);
  if (!withNet.length) return [];
  const value = man(withNet.reduce((a, r) => a + r.net, 0));
  if (!kpi.unset && value === kpi.now) return [];
  const none = rows.filter((r) => r.net === null).map((r) => `「${r.title}」`);
  const note = [
    `直近1年に振り返りを記録した企画の収支の合計（${withNet.map((r) => `「${r.title}」${r.net >= 0 ? "+" : ""}${fmt(r.net)}円`).join("、")}）`,
    none.length ? `収支の記録がない企画：${none.join("")}` : "",
    "企画に入っていない収入・支出（案件の報酬、配信の収入、日々の経費など）は含みません",
  ]
    .filter(Boolean)
    .join("。");
  return [{ pillarId: pillar.id, pillar: pillar.name, label: kpi.label, from: formatNow(kpi), to: formatKpi(value, kpi.unit), value, date: recent[0].review!.recordedAt, down: !kpi.unset && value < kpi.now, note, manual: true }];
}
