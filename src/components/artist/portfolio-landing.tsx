import { PLAYLIST_PLATFORMS } from "@/lib/domain/audience";
import { fmt } from "@/lib/domain/calc";
import { RELEASE_LABEL, type Release } from "@/lib/domain/chartmetric";
import { inkOn, readableOn } from "@/lib/domain/color";
import type { Artist, PortfolioDesign } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { HEADING_FONT } from "./portfolio-fonts";

/**
 * ポートフォリオのページに出す内容。外部に公開するページにもこれだけを渡す
 * （インタビューの要約・計画・社内の数字は入れない。Chartmetric の値は、人が載せると決めたものだけ）。
 */
export interface PortfolioContent {
  name: string;
  role: string;
  color: string;
  purpose: string;
  core: string;
  persona: string;
  values: string[];
  keywords: string[];
  /** Chartmetric から取り込んだもののうち、載せると決めたものだけ（プレイリストのフォロワー数は入れない） */
  works?: { listeners: { value: number; date: string } | null; tracks: { title: string; total: number }[]; releases: Release[]; playlists: PublicPlaylist[]; asOf: string };
}
export interface PublicPlaylist {
  platform: string;
  name: string;
  owner: string;
  editorial: boolean;
  tracks: string[];
  addedAt: string;
}

const MAX_RELEASES = 12;
const MAX_PLAYLISTS = 12;
const MAX_TRACKS = 5;

export const portfolioContent = (artist: Pick<Artist, "name" | "role" | "color" | "plan">): PortfolioContent => {
  const pf = artist.plan.portfolio;
  return {
    name: artist.name,
    role: artist.role,
    color: artist.color,
    purpose: artist.plan.purpose ?? "",
    core: pf?.core ?? "",
    persona: pf?.persona ?? "",
    values: pf?.values ?? [],
    keywords: pf?.keywords ?? [],
    works: worksOf(artist.plan),
  };
};

function worksOf(plan: Artist["plan"]): PortfolioContent["works"] {
  const show = plan.portfolio?.show;
  const cm = plan.chartmetric;
  if (!show || !cm) return undefined;
  const releases = show.releases ? (cm.releases ?? []).slice(0, MAX_RELEASES) : [];
  const playlists = show.playlists
    ? [...(cm.playlists ?? [])]
        .sort((a, b) => Number(b.editorial) - Number(a.editorial) || b.addedAt.localeCompare(a.addedAt))
        .slice(0, MAX_PLAYLISTS)
        .map((p) => ({ platform: PLAYLIST_PLATFORMS[p.platform], name: p.name, owner: p.owner, editorial: p.editorial, tracks: p.tracks, addedAt: p.addedAt }))
    : [];
  const listeners = show.listeners ? (cm.latest?.listeners ?? null) : null;
  const tracks = show.streams
    ? [...(cm.tracks ?? [])]
        .filter((t) => t.total > 0)
        .sort((a, b) => b.total - a.total)
        .slice(0, MAX_TRACKS)
        .map((t) => ({ title: t.title, total: t.total }))
    : [];
  if (!listeners && !tracks.length && !releases.length && !playlists.length) return undefined;
  return { listeners, tracks, releases, playlists, asOf: cm.latest?.at ?? "" };
}

/**
 * 1枚もののページ。見た目（design）が決めてあればその色・書体・キャッチコピーで、なければアーティスト色の既定の見た目で出す。
 * ページ全体を地の色1色で通し、左に番号つきの見出し・右に本文の誌面の組みで並べる。
 * page=true は外部公開用：画面いっぱいに出し、未入力の項目は出さない。false は社内の画面に埋め込むプレビュー。
 */
export function PortfolioLanding({ content: c, design, page = false }: { content: PortfolioContent; design?: PortfolioDesign; page?: boolean }) {
  // 色は AI の指定をそのまま使わず、文字が読める組み合わせだけを通す
  const bg = design?.bg ?? "#0b0b0c";
  const ink = inkOn(bg);
  const accent = readableOn(bg, design ? [design.accent, c.color] : [c.color], ink);
  const faint = (pct: number) => `color-mix(in oklab, ${ink} ${pct}%, transparent)`;
  const heading = HEADING_FONT[design?.font ?? "gothic"];
  const hero = design?.hero ?? "glow";
  const center = design?.align === "center";
  const H = page ? "h1" : "h2";
  const pad = page ? "px-5 md:px-12" : "px-6 md:px-10";
  const wrap = cn("mx-auto w-full max-w-6xl", pad);
  const blank = <span style={{ color: faint(35) }}>未入力</span>;
  const show = (text: string) => !!text || !page;

  const sections: { en: string; label: string; body: React.ReactNode }[] = [];
  if (show(c.purpose))
    sections.push({ en: "WHY", label: "何のために音楽をやっているか", body: <p className="text-[clamp(20px,2.4vw,32px)] font-bold leading-[1.6] tracking-tight">{c.purpose || blank}</p> });
  if (show(c.core) || show(c.persona))
    sections.push({
      en: "CORE / VISION",
      label: "アーティストとしての核・なりたい姿",
      body: (
        <div className="grid gap-10 md:grid-cols-2 md:gap-14">
          {[
            ["アーティストとしての核", c.core],
            ["なりたい人間像・アーティスト像", c.persona],
          ]
            .filter(([, t]) => show(t))
            .map(([label, t]) => (
              <div key={label}>
                <div className="text-[12px] font-semibold" style={{ color: faint(55) }}>
                  {label}
                </div>
                <p className="mt-3 text-[clamp(16px,1.4vw,18px)] leading-[2]" style={{ color: faint(88) }}>
                  {t || blank}
                </p>
              </div>
            ))}
        </div>
      ),
    });
  if (c.values.length)
    sections.push({
      en: "VALUES",
      label: "大切にしていること",
      body: (
        <ol>
          {c.values.map((v, i) => (
            <li key={v} className="flex items-baseline gap-5 border-t py-4 first:border-t-0 first:pt-0 md:gap-8" style={{ borderColor: faint(14) }}>
              <span className="w-8 shrink-0 text-[13px] font-bold tabular-nums" style={{ color: accent }}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className={cn("text-[clamp(22px,3vw,40px)] leading-[1.25]", heading)}>{v}</span>
            </li>
          ))}
        </ol>
      ),
    });
  if (c.works) sections.push({ en: "WORKS", label: "作品と数字", body: <Works works={c.works} accent={accent} faint={faint} /> });

  return (
    <div className={cn("relative overflow-hidden", page ? "min-h-svh" : "rounded-2xl")} style={{ backgroundColor: bg, color: ink }}>
      {/* ヒーロー */}
      <section className={cn("relative", page && "flex min-h-[92svh] flex-col")}>
        {hero === "glow" && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: `radial-gradient(80% 60% at 50% 115%, color-mix(in oklab, ${accent} 28%, transparent), transparent 70%)` }}
          />
        )}
        {hero === "grid" && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: `linear-gradient(90deg, ${faint(8)} 1px, transparent 1px)`, backgroundSize: "calc(100% / 6) 100%" }}
          />
        )}
        <div className={cn(wrap, "relative flex items-center justify-between gap-4 border-b py-5 text-[12px] font-semibold tracking-[0.18em]")} style={{ borderColor: faint(14) }}>
          <span>{c.name}</span>
          <span style={{ color: faint(60) }}>{c.role || "ARTIST PORTFOLIO"}</span>
        </div>
        <div className={cn(wrap, "relative flex flex-1 flex-col", page ? "pb-10 pt-20 md:pb-14" : "pb-10 pt-14 md:pb-12 md:pt-20", center && "items-center text-center")}>
          {design?.tagline && (
            <p className={cn("text-[clamp(18px,2.2vw,28px)] leading-snug", heading, page && "mt-auto")} style={{ color: accent }}>
              {design.tagline}
            </p>
          )}
          <H
            className={cn("break-words leading-[0.86] tracking-[-0.03em]", heading, design?.tagline ? "mt-4" : page && "mt-auto")}
            style={{ fontSize: `clamp(64px, ${Math.max(9, Math.min(24, 150 / Math.max(c.name.length, 1)))}vw, ${page ? 260 : 200}px)` }}
          >
            {c.name}
          </H>
        </div>
        {!!c.keywords.length && (
          <div className="relative overflow-hidden border-y py-3.5" style={{ borderColor: faint(14) }}>
            <div className="portfolio-marquee flex w-max">
              {[0, 1].map((n) => (
                <div key={n} aria-hidden={n === 1} className="flex shrink-0 items-center">
                  {c.keywords.map((k, i) => (
                    <span key={k} className={cn("flex items-center whitespace-nowrap text-[clamp(16px,1.8vw,22px)]", heading)}>
                      <span style={i % 2 ? { color: accent } : undefined}>{k}</span>
                      <span className="mx-6" style={{ color: faint(35) }}>
                        ／
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 本文：左に番号つきの見出し、右に中身 */}
      {sections.map((s, i) => (
        <section key={s.en} className={cn(wrap, "grid gap-6 py-14 md:grid-cols-12 md:gap-10 md:py-24", i > 0 && "border-t")} style={{ borderColor: faint(14) }}>
          <div className="md:col-span-4">
            <div className="flex items-baseline gap-3 text-[12px] font-bold tracking-[0.2em]">
              <span style={{ color: accent }}>{String(i + 1).padStart(2, "0")}</span>
              <span>{s.en}</span>
            </div>
            <div className="mt-2 text-[12.5px]" style={{ color: faint(55) }}>
              {s.label}
            </div>
          </div>
          <div className="min-w-0 md:col-span-8">{s.body}</div>
        </section>
      ))}

      <footer className="border-t" style={{ borderColor: faint(14) }}>
        <div className={cn(wrap, "flex flex-wrap items-end justify-between gap-4 py-8")}>
          <span className={cn("text-[clamp(28px,4vw,48px)] leading-none", heading)}>{c.name}</span>
          <span className="text-[11px] font-semibold tracking-[0.2em]" style={{ color: faint(50) }}>
            ARTIST PORTFOLIO
          </span>
        </div>
      </footer>
    </div>
  );
}

const dot = (d: string) => d.slice(0, 10).replaceAll("-", ".");

function Works({ works, accent, faint }: { works: NonNullable<PortfolioContent["works"]>; accent: string; faint: (pct: number) => string }) {
  const rule = { borderColor: faint(14) };
  const sub = { color: faint(55) };
  return (
    <div className="grid gap-14">
      {works.listeners && (
        <div>
          <Label color={sub.color}>月間リスナー（Spotify ・ {dot(works.listeners.date)} 時点）</Label>
          <div className="text-[clamp(56px,8vw,112px)] font-black leading-none tabular-nums tracking-[-0.04em]" style={{ color: accent }}>
            {fmt(works.listeners.value)}
            <span className="ml-2 text-[18px] font-bold tracking-normal" style={sub}>
              人
            </span>
          </div>
        </div>
      )}
      {works.tracks.length > 0 && (
        <div>
          <Label color={sub.color}>よく聴かれている曲</Label>
          <ol>
            {works.tracks.map((t, i) => (
              <li key={`${i}-${t.title}`} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-x-4 border-t py-4" style={rule}>
                <span className="text-[13px] font-bold tabular-nums" style={{ color: accent }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="break-words text-[clamp(17px,1.6vw,20px)] font-bold leading-snug">{t.title}</span>
                <span className="whitespace-nowrap text-[13px] tabular-nums" style={sub}>
                  {fmt(t.total)} 回再生
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {works.releases.length > 0 && (
        <div>
          <Label color={sub.color}>作品</Label>
          <ul>
            {works.releases.map((r) => (
              <li key={`${r.date}-${r.title}`} className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-baseline gap-x-4 border-t py-4" style={rule}>
                <span className="text-[13px] tabular-nums" style={sub}>
                  {dot(r.date)}
                </span>
                <span className="break-words text-[clamp(17px,1.6vw,20px)] font-bold leading-snug">{r.title}</span>
                <span className="whitespace-nowrap text-[11px] font-semibold tracking-[0.12em]" style={sub}>
                  {RELEASE_LABEL[r.type]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {works.playlists.length > 0 && (
        <div>
          <Label color={sub.color}>プレイリストへの選出</Label>
          <ul>
            {works.playlists.map((p) => (
              <li key={`${p.platform}-${p.name}`} className="border-t py-4" style={rule}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="min-w-0 break-words text-[clamp(17px,1.6vw,20px)] font-bold leading-snug">{p.name}</span>
                  <span className="text-[12px]" style={sub}>
                    {p.platform}
                    {p.editorial ? " 公式" : p.owner ? `・${p.owner}` : ""}
                  </span>
                </div>
                {p.tracks.length > 0 && (
                  <div className="mt-1 break-words text-[13px]" style={sub}>
                    {p.tracks.slice(0, 3).join("、")}
                    {p.tracks.length > 3 ? ` ほか${p.tracks.length - 3}曲` : ""}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {works.asOf && (
        <p className="-mt-8 text-[11.5px]" style={{ color: faint(40) }}>
          {dot(works.asOf)} 時点の情報です
        </p>
      )}
    </div>
  );
}

function Label({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 text-[12px] font-semibold" style={{ color }}>
      {children}
    </div>
  );
}
