import "server-only";
import { ORPCError } from "@orpc/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Approval, Artist, Deal, Knowledge, Project, Song } from "@/lib/domain/types";
import { STANDARD_TEMPLATE, type PlanTemplate } from "@/lib/domain/template";
import { DEFAULT_BENCHMARKS, type Benchmarks, defaultScopeItems, type ScopeItem } from "@/lib/domain/constants";

/**
 * 業務データの読み書き（Supabase）。テーブルは supabase/migrations/20261123100000_business_data.sql。
 * アーティスト・企画は中身を jsonb で持ち、mutate* で「読む → 変更 → version を確認して保存」を行う。
 */
type Sb = SupabaseClient;

function fail(what: string, error: { message: string }): never {
  throw new ORPCError("INTERNAL_SERVER_ERROR", { message: `${what}に失敗しました：${error.message}` });
}

/** 短い ID（例: P-k3x9q2ab） */
export function newId(prefix: string) {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

/* ---------- アーティスト ---------- */

interface ArtistRow {
  id: string;
  name: string;
  role: string;
  color: string;
  plan: Artist["plan"];
  version: number;
}
const toArtist = (r: ArtistRow): Artist => ({ id: r.id, name: r.name, role: r.role, color: r.color, plan: r.plan });

export async function listArtists(sb: Sb): Promise<Artist[]> {
  const { data, error } = await sb.from("artists").select("id, name, role, color, plan, version").order("created_at");
  if (error) fail("アーティストの取得", error);
  return (data as ArtistRow[]).map(toArtist);
}

export async function getArtist(sb: Sb, id: string): Promise<Artist> {
  const { data, error } = await sb.from("artists").select("id, name, role, color, plan, version").eq("id", id).maybeSingle();
  if (error) fail("アーティストの取得", error);
  if (!data) throw new ORPCError("NOT_FOUND", { message: "アーティストが見つかりません" });
  return toArtist(data as ArtistRow);
}

export async function insertArtist(sb: Sb, a: Artist) {
  const { error } = await sb.from("artists").insert({ id: a.id, name: a.name, role: a.role, color: a.color, plan: a.plan });
  if (error) fail("アーティストの作成", error);
}

/** 同時編集に備え、version が変わっていたら読み直してやり直す */
export async function mutateArtist<T>(sb: Sb, id: string, fn: (a: Artist) => T): Promise<T> {
  for (let i = 0; i < 4; i++) {
    const { data, error } = await sb.from("artists").select("id, name, role, color, plan, version").eq("id", id).maybeSingle();
    if (error) fail("アーティストの取得", error);
    if (!data) throw new ORPCError("NOT_FOUND", { message: "アーティストが見つかりません" });
    const row = data as ArtistRow;
    const a = toArtist(row);
    const result = fn(a);
    const { data: updated, error: upErr } = await sb
      .from("artists")
      .update({ name: a.name, role: a.role, color: a.color, plan: a.plan, version: row.version + 1, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("version", row.version)
      .select("id");
    if (upErr) fail("アーティストの保存", upErr);
    if (updated?.length) return result;
  }
  throw new ORPCError("CONFLICT", { message: "ほかの人が同時に更新しました。もう一度お試しください" });
}

/* ---------- 企画 ---------- */

interface ProjectRow {
  id: string;
  artist_id: string;
  data: Omit<Project, "id" | "artistId">;
  version: number;
}
const toProject = (r: ProjectRow): Project => ({ ...r.data, id: r.id, artistId: r.artist_id });
const projectData = (p: Project): Omit<Project, "id" | "artistId"> => {
  const rest: Partial<Project> = { ...p };
  delete rest.id;
  delete rest.artistId;
  return rest as Omit<Project, "id" | "artistId">;
};

export async function listProjects(sb: Sb): Promise<Project[]> {
  const { data, error } = await sb.from("projects").select("id, artist_id, data, version").order("created_at");
  if (error) fail("企画の取得", error);
  return (data as ProjectRow[]).map(toProject);
}

export async function getProject(sb: Sb, id: string): Promise<Project> {
  const { data, error } = await sb.from("projects").select("id, artist_id, data, version").eq("id", id).maybeSingle();
  if (error) fail("企画の取得", error);
  if (!data) throw new ORPCError("NOT_FOUND", { message: "企画が見つかりません" });
  return toProject(data as ProjectRow);
}

export async function insertProject(sb: Sb, p: Project) {
  const { error } = await sb.from("projects").insert({ id: p.id, artist_id: p.artistId, data: projectData(p) });
  if (error) fail("企画の作成", error);
}

export async function mutateProject<T>(sb: Sb, id: string, fn: (p: Project) => T): Promise<T> {
  for (let i = 0; i < 4; i++) {
    const { data, error } = await sb.from("projects").select("id, artist_id, data, version").eq("id", id).maybeSingle();
    if (error) fail("企画の取得", error);
    if (!data) throw new ORPCError("NOT_FOUND", { message: "企画が見つかりません" });
    const row = data as ProjectRow;
    const p = toProject(row);
    const result = fn(p);
    const { data: updated, error: upErr } = await sb
      .from("projects")
      .update({ data: projectData(p), version: row.version + 1, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("version", row.version)
      .select("id");
    if (upErr) fail("企画の保存", upErr);
    if (updated?.length) return result;
  }
  throw new ORPCError("CONFLICT", { message: "ほかの人が同時に更新しました。もう一度お試しください" });
}

/* ---------- 判断待ち ---------- */

interface ApprovalRow {
  id: string;
  kind: Approval["kind"];
  project_id: string | null;
  artist_id: string;
  ref: string;
  title: string;
  reason: string;
  due: string;
  ws: boolean;
  artist: boolean;
  artist_via: "app" | "ws" | null;
}
const toApproval = (r: ApprovalRow): Approval => ({
  id: r.id,
  kind: r.kind,
  projectId: r.project_id,
  artistId: r.artist_id,
  ref: r.ref,
  title: r.title,
  reason: r.reason,
  due: r.due,
  ws: r.ws,
  artist: r.artist,
  artistVia: r.artist_via,
});
const APPROVAL_COLUMNS = "id, kind, project_id, artist_id, ref, title, reason, due, ws, artist, artist_via";

export async function listApprovals(sb: Sb): Promise<Approval[]> {
  const { data, error } = await sb.from("approvals").select(APPROVAL_COLUMNS).order("created_at", { ascending: false });
  if (error) fail("判断待ちの取得", error);
  return (data as ApprovalRow[]).map(toApproval);
}

export async function getApproval(sb: Sb, id: string): Promise<Approval> {
  const { data, error } = await sb.from("approvals").select(APPROVAL_COLUMNS).eq("id", id).maybeSingle();
  if (error) fail("判断待ちの取得", error);
  if (!data) throw new ORPCError("NOT_FOUND", { message: "判断待ちが見つかりません" });
  return toApproval(data as ApprovalRow);
}

export async function insertApproval(sb: Sb, a: Approval) {
  const { error } = await sb.from("approvals").insert({
    id: a.id,
    kind: a.kind,
    project_id: a.projectId,
    artist_id: a.artistId,
    ref: a.ref,
    title: a.title,
    reason: a.reason,
    due: a.due,
    ws: a.ws,
    artist: a.artist,
  });
  if (error) fail("判断待ちの作成", error);
}

export async function updateApproval(sb: Sb, id: string, patch: Partial<Pick<Approval, "ws" | "artist" | "artistVia">>) {
  const row: Record<string, unknown> = {};
  if (patch.ws !== undefined) row.ws = patch.ws;
  if (patch.artist !== undefined) {
    row.artist = patch.artist;
    row.artist_via = patch.artist ? (patch.artistVia ?? "ws") : null;
    row.artist_at = patch.artist ? new Date().toISOString() : null;
  }
  const { error } = await sb.from("approvals").update(row).eq("id", id);
  if (error) fail("判断待ちの更新", error);
}

/** まだ確定していない、プランの合意（ref ごと）を取り下げる。内容が変わったら新しい判断待ちを作り直し、前の内容への承認が残らないようにする */
export async function withdrawPlanApprovals(sb: Sb, artistId: string, ref: string): Promise<{ given: boolean }> {
  const open = (await listApprovals(sb)).filter((a) => a.kind === "plan" && a.artistId === artistId && a.ref === ref && !(a.ws && a.artist));
  if (open.length) {
    const { error } = await sb.from("approvals").delete().in("id", open.map((a) => a.id));
    if (error) fail("判断待ちの取り下げ", error);
  }
  return { given: open.some((a) => a.ws || a.artist) };
}

/* ---------- 楽曲・案件・ナレッジ ---------- */

type SongRow = Omit<Song, "projectId"> & { id: string; project_id: string | null };
const toSong = ({ project_id, ...r }: SongRow): Song => ({ ...r, projectId: project_id });

export async function listSongs(sb: Sb, by: { artistId?: string; projectId?: string }): Promise<Song[]> {
  let q = sb.from("songs").select("id, project_id, no, title, beat, stage, rights, memo").order("sort").order("no");
  if (by.artistId) q = q.eq("artist_id", by.artistId);
  if (by.projectId) q = q.eq("project_id", by.projectId);
  const { data, error } = await q;
  if (error) fail("楽曲の取得", error);
  return (data as SongRow[]).map(toSong);
}

export async function saveSong(sb: Sb, artistId: string, song: Song) {
  const row = { artist_id: artistId, project_id: song.projectId ?? null, no: song.no, title: song.title, beat: song.beat, stage: song.stage, rights: song.rights, memo: song.memo };
  const { error } = song.id ? await sb.from("songs").update(row).eq("id", song.id) : await sb.from("songs").insert({ ...row, sort: 999 });
  if (error) fail("楽曲の保存", error);
}

export async function removeSong(sb: Sb, id: string) {
  const { error } = await sb.from("songs").delete().eq("id", id);
  if (error) fail("楽曲の削除", error);
}

export async function listDeals(sb: Sb, artistId?: string): Promise<Deal[]> {
  let q = sb.from("deals").select("id, artist_id, title, stage, date, fee, next, sensitive").order("date", { ascending: false });
  if (artistId) q = q.eq("artist_id", artistId);
  const { data, error } = await q;
  if (error) fail("案件の取得", error);
  return (data as (Omit<Deal, "artistId"> & { artist_id: string })[]).map(({ artist_id, ...d }) => ({ ...d, artistId: artist_id }));
}

export async function getDeal(sb: Sb, id: string): Promise<Deal> {
  const { data, error } = await sb.from("deals").select("id, artist_id, title, stage, date, fee, next, sensitive").eq("id", id).maybeSingle();
  if (error) fail("案件の取得", error);
  if (!data) throw new ORPCError("NOT_FOUND", { message: "案件が見つかりません" });
  const { artist_id, ...d } = data as Omit<Deal, "artistId"> & { artist_id: string };
  return { ...d, artistId: artist_id };
}

export async function saveDeal(sb: Sb, d: Deal) {
  const row = { id: d.id, artist_id: d.artistId, title: d.title, stage: d.stage, date: d.date, fee: d.fee, next: d.next, sensitive: !!d.sensitive };
  const { error } = await sb.from("deals").upsert(row);
  if (error) fail("案件の保存", error);
}

/* ---------- 設定（社内の目安） ---------- */

export async function getBenchmarks(sb: Sb): Promise<Benchmarks> {
  const { data } = await sb.from("app_settings").select("value").eq("key", "benchmarks").maybeSingle();
  return { ...DEFAULT_BENCHMARKS, ...((data?.value as Partial<Benchmarks>) ?? {}) };
}

export async function saveBenchmarks(sb: Sb, bm: Benchmarks) {
  const { error } = await sb.from("app_settings").upsert({ key: "benchmarks", value: bm, updated_at: new Date().toISOString() });
  if (error) fail("社内の目安の保存", error);
}

/** 業務範囲のひな形。管理者が保存したものがあればそれ、なければ最初のひな形 */
export async function getScopeTemplate(sb: Sb): Promise<{ items: ScopeItem[]; updatedAt: string | null }> {
  const { data } = await sb.from("app_settings").select("value, updated_at").eq("key", "scope").maybeSingle();
  const items = (data?.value as { items?: ScopeItem[] } | null)?.items;
  return items?.length ? { items, updatedAt: data?.updated_at ?? null } : { items: defaultScopeItems(), updatedAt: null };
}

/** 業務範囲のひな形を上書きする。すでに登録済みのアーティストの業務範囲は変えない */
export async function saveScopeTemplate(sb: Sb, items: ScopeItem[]) {
  const { error } = await sb.from("app_settings").upsert({ key: "scope", value: { items }, updated_at: new Date().toISOString() });
  if (error) fail("業務範囲のひな形の保存", error);
}

export async function listKnowledge(sb: Sb): Promise<Knowledge[]> {
  const { data, error } = await sb.from("knowledge").select("project_id, artist_id, title, date, metrics, learning").order("created_at", { ascending: false });
  if (error) fail("ナレッジの取得", error);
  return (data as { project_id: string | null; artist_id: string; title: string; date: string; metrics: [string, string][]; learning: string }[]).map((k) => ({
    projectId: k.project_id,
    artistId: k.artist_id,
    title: k.title,
    date: k.date,
    metrics: k.metrics,
    learning: k.learning,
  }));
}

export async function insertKnowledge(sb: Sb, k: Knowledge) {
  const { error } = await sb.from("knowledge").insert({ project_id: k.projectId, artist_id: k.artistId, title: k.title, date: k.date, metrics: k.metrics, learning: k.learning });
  if (error) fail("ナレッジの登録", error);
}

/* ---------- 計画テンプレート ---------- */

interface TemplateRow {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  tasks: PlanTemplate["tasks"];
  budget: PlanTemplate["budget"];
  colors: PlanTemplate["colors"] | null;
}
const toTemplate = (r: TemplateRow): PlanTemplate => ({ id: r.id, name: r.name, description: r.description, isDefault: r.is_default, tasks: r.tasks, budget: r.budget, colors: r.colors ?? {} });
const TEMPLATE_COLUMNS = "id, name, description, is_default, tasks, budget, colors";

export async function listTemplates(sb: Sb): Promise<PlanTemplate[]> {
  const { data, error } = await sb.from("plan_templates").select(TEMPLATE_COLUMNS).order("is_default", { ascending: false }).order("created_at");
  if (error) fail("テンプレートの取得", error);
  return (data as TemplateRow[]).map(toTemplate);
}

/** テンプレートを取る。id がなければ既定、DB に1つもなければ標準テンプレート */
export async function getTemplate(sb: Sb, id?: string | null): Promise<PlanTemplate> {
  let q = sb.from("plan_templates").select(TEMPLATE_COLUMNS);
  q = id ? q.eq("id", id) : q.eq("is_default", true);
  const { data, error } = await q.maybeSingle();
  if (error) fail("テンプレートの取得", error);
  if (data) return toTemplate(data as TemplateRow);
  if (id) throw new ORPCError("NOT_FOUND", { message: "テンプレートが見つかりません" });
  return { id: "standard", isDefault: true, ...STANDARD_TEMPLATE };
}

/** 企画のガントチャートの行の色：作ったときのテンプレート（消されていれば既定のテンプレート）の色 */
export async function laneColorsFor(sb: Sb, templateId?: string | null): Promise<PlanTemplate["colors"]> {
  if (templateId) {
    const { data } = await sb.from("plan_templates").select("colors").eq("id", templateId).maybeSingle();
    if (data) return (data.colors as PlanTemplate["colors"] | null) ?? {};
  }
  return (await getTemplate(sb)).colors;
}
