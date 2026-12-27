/** 曲（収録候補）の段階と権利の確認状況を、AI 相談とキャリアレビューの議題に渡す形にする */
import { RIGHTS_LABELS, SONG_STAGES } from "./constants";
import type { Project, Song } from "./types";

/** まだ確認できていない権利の名前（「対象外」は含めない） */
export const unclearedRights = (s: Pick<Song, "rights">) => RIGHTS_LABELS.filter((_, i) => s.rights[i] === "ng");

const projectOf = (s: Song, projects: Pick<Project, "id" | "title">[]) => projects.find((p) => p.id === s.projectId)?.title ?? null;

/** AI に渡す1曲分の行 */
export function songLine(s: Song, projects: Pick<Project, "id" | "title">[]): string {
  const ng = unclearedRights(s);
  const project = projectOf(s, projects);
  return `- ${s.no}「${s.title}」：段階 ${SONG_STAGES[s.stage] ?? "不明"}${s.beat ? `、ビート ${s.beat}` : ""}、${ng.length ? `権利の未確認 ${ng.join("・")}` : "権利は確認済み"}${project ? `、企画「${project}」の収録候補` : ""}${s.memo ? `、メモ：${s.memo}` : ""}`;
}

const SHOWN = 5;
/** キャリアレビューの議題：権利の確認が残っている曲（企画ごとにまとめる）。なければ null */
export function songsAgenda(songs: Song[], projects: Pick<Project, "id" | "title">[]): string | null {
  const open = songs.filter((s) => unclearedRights(s).length);
  if (!open.length) return null;
  const groups = new Map<string, string[]>();
  open.slice(0, SHOWN).forEach((s) => {
    const project = projectOf(s, projects);
    const key = project ? `企画「${project}」` : "企画に入っていない曲";
    groups.set(key, [...(groups.get(key) ?? []), `「${s.title}」${unclearedRights(s).join("・")}`]);
  });
  const text = [...groups].map(([key, xs]) => `${key}：${xs.join("、")}`).join("／");
  return `権利の確認が残っている曲（${open.length}曲）。${text}${open.length > SHOWN ? ` ほか${open.length - SHOWN}曲` : ""}`;
}
