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
 * page=true は外部公開用：画面いっぱいに出し、未入力の項目は出さない。
 */
export function PortfolioLanding({ content: c, design, page = false }: { content: PortfolioContent; design?: PortfolioDesign; page?: boolean }) {
  // 色は AI の指定をそのまま使わず、文字が読める組み合わせだけを通す
  const bg = design?.bg ?? "#020617";
  const ink = inkOn(bg);
  const glow = design?.accent ?? c.color;
  const onHero = design ? readableOn(bg, [design.accent], ink) : `color-mix(in oklab, ${c.color} 55%, white)`;
  const onCard = design ? readableOn("#ffffff", [design.accent, design.bg], "#0f172a") : c.color;
  const faint = (pct: number) => `color-mix(in oklab, ${ink} ${pct}%, transparent)`;
  const heading = HEADING_FONT[design?.font ?? "gothic"];
  const hero = design?.hero ?? "glow";
  const center = design?.align === "center";
  const blank = <span className="text-slate-400">未入力</span>;
  const H = page ? "h1" : "h2";
  const wrap = page ? "mx-auto w-full max-w-6xl px-5 md:px-12" : "";

  const heroSection = (
    <section className={cn("relative overflow-hidden", page ? "flex min-h-[88svh] flex-col" : "rounded-2xl")} style={{ backgroundColor: bg, color: ink }}>
      {hero === "glow" && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: `radial-gradient(60% 90% at 88% 0%, color-mix(in oklab, ${glow} 70%, transparent), transparent 70%), radial-gradient(45% 70% at 0% 100%, color-mix(in oklab, ${glow} 35%, transparent), transparent 70%)` }}
        />
      )}
      {hero === "grid" && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: `linear-gradient(${faint(9)} 1px, transparent 1px), linear-gradient(90deg, ${faint(9)} 1px, transparent 1px)`, backgroundSize: "56px 56px" }}
        />
      )}
      {hero === "flat" && <div aria-hidden className="absolute inset-x-0 top-0 h-2" style={{ backgroundColor: glow }} />}
      <div className={cn("relative", page ? cn(wrap, "flex flex-1 flex-col pb-12 pt-8 md:pb-16 md:pt-10") : "px-6 pb-10 pt-12 md:px-12 md:pb-14 md:pt-20", center && "text-center")}>
        {design ? (
          <>
            <div className="text-[13px] tracking-[0.12em]">
              <b>{c.name}</b>
              {c.role && <span style={{ color: faint(60) }}> ・ {c.role}</span>}
            </div>
            <H className={cn("text-balance leading-[1.18]", page ? "mt-auto pt-16 text-[clamp(40px,8vw,112px)]" : "mt-5 text-[clamp(34px,6.6vw,84px)]", heading)}>{design.tagline}</H>
          </>
        ) : (
          <>
            {c.role && (
              <div className={cn("text-[12px] font-semibold tracking-[0.18em]", page && "mt-auto pt-16")} style={{ color: faint(60) }}>
                {c.role}
              </div>
            )}
            <H className={cn("font-black leading-[1.02] tracking-tight", page ? cn("text-[clamp(48px,10vw,140px)]", c.role ? "mt-3" : "mt-auto pt-16") : "mt-3 text-[clamp(40px,7.5vw,96px)]")}>{c.name}</H>
          </>
        )}
        {(c.purpose || !page) && (
          <>
            <div className={cn("mt-10 flex items-center gap-3 text-[12px] font-bold tracking-[0.12em] md:mt-14", center && "justify-center")} style={{ color: onHero }}>
              <span className="h-px w-8 bg-current" />
              何のために音楽をやっているか
              {center && <span className="h-px w-8 bg-current" />}
            </div>
            <p className={cn("mt-4 max-w-[46rem] text-[clamp(18px,2.1vw,26px)] font-bold leading-[1.65] tracking-tight", center && "mx-auto")}>{c.purpose || <span style={{ color: faint(40) }}>未入力</span>}</p>
          </>
        )}
      </div>
      {!!c.keywords.length && (
        <div className="relative overflow-hidden border-t py-4" style={{ borderColor: faint(12) }}>
          <div className="portfolio-marquee flex w-max">
            {[0, 1].map((n) => (
              <div key={n} aria-hidden={n === 1} className="flex shrink-0 items-center">
                {c.keywords.map((k, i) => (
                  <span key={k} className={cn("flex items-center whitespace-nowrap text-[clamp(18px,2.4vw,30px)]", heading)}>
                    <span style={i % 2 ? { color: onHero } : undefined}>{k}</span>
                    <span className="mx-5 size-1.5 rounded-full" style={{ backgroundColor: faint(30) }} />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );

  if (!page) {
    return (
      <div className="grid gap-4">
        {heroSection}
        <div className="grid gap-4 md:grid-cols-2">
          <Block color={onCard} en="CORE" label="アーティストとしての核">
            {c.core || blank}
          </Block>
          <Block color={onCard} en="VISION" label="なりたい人間像・アーティスト像">
            {c.persona || blank}
          </Block>
        </div>
        {!!c.values.length && (
          <section className="rounded-2xl border bg-card p-6 shadow-xs md:p-10">
            <Eyebrow color={onCard} en="VALUES" label="大切にしていること" />
            <Values values={c.values} color={onCard} font={design ? heading : "font-bold"} />
          </section>
        )}
        {c.works && (
          <section className="rounded-2xl border bg-card p-6 shadow-xs md:p-10">
            <Works works={c.works} color={onCard} />
          </section>
        )}
      </div>
    );
  }

  // 外部公開用：カードの枠を使わず、罫線と余白で区切る
  const statements = [
    { en: "CORE", label: "アーティストとしての核", text: c.core },
    { en: "VISION", label: "なりたい人間像・アーティスト像", text: c.persona },
  ].filter((s) => s.text);
  return (
    <div className="min-h-svh bg-white text-slate-900">
      {heroSection}
      {!!statements.length && (
        <section className={cn(wrap, "grid gap-12 py-16 md:grid-cols-2 md:gap-16 md:py-24")}>
          {statements.map((s) => (
            <div key={s.en} className="border-t-2 pt-6" style={{ borderColor: onCard }}>
              <Eyebrow color={onCard} en={s.en} label={s.label} />
              <p className="mt-6 text-[clamp(17px,1.6vw,20px)] font-medium leading-[2]">{s.text}</p>
            </div>
          ))}
        </section>
      )}
      {!!c.values.length && (
        <section className={cn(wrap, "pb-16 md:pb-24", !statements.length && "pt-16 md:pt-24")}>
          <Eyebrow color={onCard} en="VALUES" label="大切にしていること" />
          <Values values={c.values} color={onCard} font={design ? heading : "font-bold"} />
        </section>
      )}
      {c.works && (
        <section className={cn(wrap, "border-t pb-16 pt-16 md:pb-24 md:pt-24")}>
          <Works works={c.works} color={onCard} />
        </section>
      )}
      <footer className="border-t">
        <div className={cn(wrap, "flex flex-wrap items-center justify-between gap-2 py-8 text-[12px] text-slate-500")}>
          <b className="tracking-[0.12em] text-slate-700">{c.name}</b>
          <span>Artist Portfolio</span>
        </div>
      </footer>
    </div>
  );
}

const dot = (d: string) => d.slice(0, 10).replaceAll("-", ".");

function Works({ works, color }: { works: NonNullable<PortfolioContent["works"]>; color: string }) {
  const both = works.releases.length > 0 && works.playlists.length > 0;
  const numbers = !!works.listeners || works.tracks.length > 0;
  return (
    <>
      {numbers && (
        <div className={cn("grid gap-12", works.listeners && works.tracks.length > 0 && "md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-16", (both || works.releases.length > 0 || works.playlists.length > 0) && "mb-14 md:mb-20")}>
          {works.listeners && (
            <div>
              <Eyebrow color={color} en="LISTENERS" label="月間リスナー" />
              <div className="mt-6 border-t pt-5">
                <div className="text-[clamp(40px,5vw,64px)] font-black leading-none tabular-nums tracking-tight" style={{ color }}>
                  {fmt(works.listeners.value)}
                  <span className="ml-1.5 text-[16px] font-bold text-slate-500">人</span>
                </div>
                <div className="mt-2 text-[12.5px] text-slate-500">Spotify ・ {dot(works.listeners.date)} 時点</div>
              </div>
            </div>
          )}
          {works.tracks.length > 0 && (
            <div>
              <Eyebrow color={color} en="TOP TRACKS" label="よく聴かれている曲" />
              <ol className="mt-6">
                {works.tracks.map((t, i) => (
                  <li key={`${i}-${t.title}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-4 border-t py-3.5">
                    <span className="text-[13px] font-black tabular-nums" style={{ color }}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="break-words text-[15.5px] font-bold leading-snug">{t.title}</span>
                    <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-600">{fmt(t.total)} 回再生</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
      <div className={cn("grid gap-12", both && "md:grid-cols-2 md:gap-16", !works.releases.length && !works.playlists.length && "hidden")}>
        {works.releases.length > 0 && (
          <div>
            <Eyebrow color={color} en="WORKS" label="作品" />
            <ul className="mt-6">
              {works.releases.map((r) => (
                <li key={`${r.date}-${r.title}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 border-t py-3.5">
                  <span className="text-[12.5px] tabular-nums text-slate-500">{dot(r.date)}</span>
                  <span className="min-w-0">
                    <span className="break-words text-[15.5px] font-bold leading-snug">{r.title}</span>
                    <span className="ml-2 whitespace-nowrap rounded-full border px-2 py-0.5 align-[2px] text-[10.5px] font-semibold text-slate-500">{RELEASE_LABEL[r.type]}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {works.playlists.length > 0 && (
          <div>
            <Eyebrow color={color} en="PLAYLISTS" label="プレイリストへの選出" />
            <ul className="mt-6">
              {works.playlists.map((p) => (
                <li key={`${p.platform}-${p.name}`} className="border-t py-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="min-w-0 break-words text-[15.5px] font-bold leading-snug">{p.name}</span>
                    <span className="text-[12px] text-slate-500">
                      {p.platform}
                      {p.editorial ? " 公式" : p.owner ? `・${p.owner}` : ""}
                    </span>
                  </div>
                  {p.tracks.length > 0 && <div className="mt-1 break-words text-[13px] text-slate-600">{p.tracks.slice(0, 3).join("、")}{p.tracks.length > 3 ? ` ほか${p.tracks.length - 3}曲` : ""}</div>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {works.asOf && <p className="mt-6 text-[11.5px] text-slate-400">{dot(works.asOf)} 時点の情報です</p>}
    </>
  );
}

function Values({ values, color, font }: { values: string[]; color: string; font: string }) {
  return (
    <ol className="mt-6 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
      {values.map((v, i) => (
        <li key={v} className="flex items-baseline gap-4 border-t py-5">
          <span className="text-[28px] font-black leading-none tabular-nums" style={{ color }}>
            {String(i + 1).padStart(2, "0")}
          </span>
          <span className={cn("text-[17px] leading-snug", font)}>{v}</span>
        </li>
      ))}
    </ol>
  );
}

function Eyebrow({ color, en, label }: { color: string; en: string; label: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="text-[12px] font-black tracking-[0.2em]" style={{ color }}>
        {en}
      </span>
      <span className="text-[12.5px] font-semibold text-muted-foreground">{label}</span>
    </div>
  );
}

function Block({ color, en, label, children }: { color: string; en: string; label: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-6 shadow-xs md:p-10">
      <Eyebrow color={color} en={en} label={label} />
      <p className="mt-5 text-[16px] font-medium leading-[2]">{children}</p>
    </section>
  );
}
