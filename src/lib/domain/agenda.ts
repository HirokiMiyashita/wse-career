import { currentStep, formatNow, isLate, pillarProgress, progress } from "./calc";
import { newPlaylists, playlistText } from "./audience";
import { kpiUpdates } from "./chartmetric";
import { moneyUpdates } from "./money";
import { renewalText } from "./plan-period";
import { stepEndMonths, stepGoalStatus, stepGoalStatusText } from "./step-goals";
import { PHASES } from "./constants";
import { songsAgenda } from "./songs";
import type { Approval, Artist, Project, Song } from "./types";

/** 振り返りを記録したあと、まだキャリアレビューで扱っていない企画 */
export function unreviewedProjects(artist: Artist, projects: Project[]): Project[] {
  // プランの策定・見直しの記録では、企画の振り返りを扱っていない
  const reviews = artist.plan.reviews.filter((r) => !r.kind.includes("プラン"));
  return projects.filter((p) => {
    const recordedAt = p.review?.recordedAt;
    if (p.artistId !== artist.id || p.phase < 5 || !recordedAt) return false;
    // 扱った企画を残していない古いレビューは、日付で判断する
    return !reviews.some((r) => (r.projects ? r.projects.includes(p.id) : recordedAt <= r.date));
  });
}

const PLAYLISTS_SHOWN = 5;
/** キャリアレビューの議題を、振り返り・柱・企画・曲の権利・判断待ちから自動で作る。songs はこのアーティストの曲 */
export function buildAgenda(artist: Artist, projects: Project[], approvals: Approval[], now: string, songs: Song[] = []): string[] {
  const pl = artist.plan;
  const items: string[] = [];
  unreviewedProjects(artist, projects).forEach((p) => {
    const r = p.review!;
    const results = r.kpis.filter((k) => k.result !== "未入力").map((k) => `${k.label} ${k.result}・${k.verdict}`);
    items.push(`振り返り「${p.title}」：${results.join("、") || "結果は未入力"}${r.next.length ? `。次に活かすこと：${r.next.join("／")}` : ""}`);
  });
  const renew = renewalText(pl, now);
  if (renew) items.push(renew);
  pl.pillars.forEach((p) =>
    items.push(`柱「${p.name}」の進み具合：${Math.round(pillarProgress(p) * 100)}%（${p.kpis.map((k) => `${k.label} ${formatNow(k)}`).join("、")}）`),
  );
  // いまの時期の終わりの目標（途中の目標を決めているときだけ）に対して、どこまで来ているか
  const here = currentStep(pl.steps, now);
  const status = stepGoalStatus(pl.steps, pl.pillars, here);
  if (status.length) {
    const end = stepEndMonths(pl.steps, parseInt(pl.horizon))[here];
    const until = end ? `${Number(end.slice(0, 4))}年${Number(end.slice(5))}月末まで` : "この時期の終わりまで";
    items.push(`いまの時期（${pl.steps[here].label}）の目標に対して（${until}）：${status.map(stepGoalStatusText).join("、")}`);
  }
  const updates = kpiUpdates(pl);
  if (updates.length) items.push(`Chartmetric の値と違う指標：${updates.map((u) => `${u.label} ${u.from} → ${u.to}`).join("、")}`);
  const money = moneyUpdates(artist.id, pl, projects, now)[0];
  if (money) items.push(`企画の収支から見た${money.label}：直近1年の合計 ${money.to}（柱の「いま」は ${money.from}）。反映するかを決める`);
  const fresh = newPlaylists(pl, now);
  if (fresh.length) items.push(`新しく載ったプレイリスト：${fresh.slice(0, PLAYLISTS_SHOWN).map((p) => playlistText(p)).join("、")}${fresh.length > PLAYLISTS_SHOWN ? ` ほか${fresh.length - PLAYLISTS_SHOWN}件` : ""}`);
  const cur = currentStep(pl.steps, now);
  const active = projects.filter((p) => p.artistId === artist.id && p.phase < 5);
  active.forEach((p) => {
    const late = p.tasks.filter((t) => isLate(t, now)).length;
    const behind = p.step < cur ? `・前の時期（${pl.steps[p.step]?.label}）の企画` : "";
    items.push(`企画「${p.title}」：${PHASES[p.phase]}・進捗${progress(p)}%${late ? `・遅れ${late}件` : ""}${behind}`);
  });
  if (!active.some((p) => p.step >= cur)) items.push(`いまのステップ（${pl.steps[cur]?.label}：${pl.steps[cur]?.text}）で進めている企画がないため、次の企画を決める`);
  const rights = songsAgenda(songs, projects);
  if (rights) items.push(rights);
  approvals.filter((a) => !(a.ws && a.artist) && a.artistId === artist.id).forEach((a) => items.push(`本人と決めること：${a.title}`));
  if (pl.ideas.length) items.push(`構想中の企画（${pl.ideas.map((i) => i.title).join("／")}）の扱い`);
  return items;
}
