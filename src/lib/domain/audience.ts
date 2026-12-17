import { addDays, fmt } from "./calc";
import type { CareerPlan } from "./types";

/** Chartmetric から取り込んだ、リスナーの多い地域（会場選び・ツアーの順番の根拠）と、載っているプレイリスト */

/* ---------- 地域 ---------- */

export interface RegionCount {
  /** Chartmetric の表記（英語） */
  name: string;
  /** 国コード（JP など） */
  code: string;
  listeners: number;
  /** Chartmetric の推定値 */
  estimated: boolean;
}
export interface Regions {
  /** 何日時点か */
  date: string;
  cities: RegionCount[];
  countries: RegionCount[];
}

/** 都道府県ごとの都市。Chartmetric は梅田・千代田のような区や街も別の都市として返すので、都道府県にまとめる */
const PREFECTURES: Record<string, string> = {
  北海道: "Sapporo:札幌,Asahikawa:旭川,Hakodate:函館,Obihiro:帯広,Kushiro:釧路,Tomakomai:苫小牧,Otaru:小樽",
  青森: "Aomori:青森,Hachinohe:八戸,Hirosaki:弘前",
  岩手: "Morioka:盛岡",
  宮城: "Sendai:仙台,Ishinomaki:石巻",
  秋田: "Akita:秋田",
  山形: "Yamagata:山形",
  福島: "Fukushima:福島,Koriyama:郡山,Iwaki:いわき,Aizuwakamatsu:会津若松",
  茨城: "Mito:水戸,Tsukuba:つくば,Hitachi:日立",
  栃木: "Utsunomiya:宇都宮,Oyama:小山",
  群馬: "Takasaki:高崎,Maebashi:前橋,Ota:太田,Isesaki:伊勢崎",
  埼玉: "Saitama:さいたま,Kawaguchi:川口,Kawagoe:川越,Tokorozawa:所沢,Koshigaya:越谷,Soka:草加,Kasukabe:春日部,Omiya:大宮,Urawa:浦和,Kumagaya:熊谷,Ageo:上尾",
  千葉: "Chiba:千葉,Matsudo:松戸,Funabashi:船橋,Kashiwa:柏,Ichikawa:市川,Ichihara:市原,Urayasu:浦安,Narita:成田",
  東京:
    "Tokyo:東京,Chiyoda:千代田,Nakano:中野,Machida:町田,Shibuya:渋谷,Shinjuku:新宿,Minato:港,Setagaya:世田谷,Hachioji:八王子,Tachikawa:立川,Musashino:武蔵野,Kichijoji:吉祥寺,Chofu:調布,Adachi:足立,Nerima:練馬,Itabashi:板橋,Edogawa:江戸川,Koto:江東,Shinagawa:品川,Meguro:目黒,Toshima:豊島,Ikebukuro:池袋,Suginami:杉並,Sumida:墨田,Taito:台東,Bunkyo:文京,Katsushika:葛飾,Arakawa:荒川",
  神奈川: "Yokohama:横浜,Kawasaki:川崎,Sagamihara:相模原,Fujisawa:藤沢,Yokosuka:横須賀,Hiratsuka:平塚,Atsugi:厚木,Odawara:小田原,Chigasaki:茅ヶ崎,Yamato:大和,Kamakura:鎌倉",
  新潟: "Niigata:新潟,Nagaoka:長岡",
  富山: "Toyama:富山,Takaoka:高岡",
  石川: "Kanazawa:金沢",
  福井: "Fukui:福井",
  山梨: "Kofu:甲府",
  長野: "Nagano:長野,Matsumoto:松本",
  岐阜: "Gifu:岐阜,Ogaki:大垣",
  静岡: "Shizuoka:静岡,Hamamatsu:浜松,Numazu:沼津",
  愛知: "Nagoya:名古屋,Toyota:豊田,Toyohashi:豊橋,Okazaki:岡崎,Ichinomiya:一宮,Kasugai:春日井",
  三重: "Tsu:津,Yokkaichi:四日市,Suzuka:鈴鹿",
  滋賀: "Otsu:大津,Kusatsu:草津",
  京都: "Kyoto:京都,Uji:宇治",
  大阪: "Osaka:大阪,Umeda:梅田,Suita:吹田,Hirakata:枚方,Sakai:堺,Higashiosaka:東大阪,Toyonaka:豊中,Takatsuki:高槻,Ibaraki:茨木,Yao:八尾,Neyagawa:寝屋川,Namba:難波,Kishiwada:岸和田",
  兵庫: "Kobe:神戸,Himeji:姫路,Amagasaki:尼崎,Nishinomiya:西宮,Akashi:明石,Kakogawa:加古川,Takarazuka:宝塚,Itami:伊丹",
  奈良: "Nara:奈良",
  和歌山: "Wakayama:和歌山",
  鳥取: "Tottori:鳥取,Yonago:米子",
  島根: "Matsue:松江",
  岡山: "Okayama:岡山,Kurashiki:倉敷",
  広島: "Hiroshima:広島,Fukuyama:福山",
  山口: "Yamaguchi:山口,Shimonoseki:下関",
  徳島: "Tokushima:徳島",
  香川: "Takamatsu:高松",
  愛媛: "Matsuyama:松山",
  高知: "Kochi:高知",
  福岡: "Fukuoka:福岡,Kitakyushu:北九州,Kurume:久留米,Hakata:博多,Tenjin:天神",
  佐賀: "Saga:佐賀",
  長崎: "Nagasaki:長崎,Sasebo:佐世保",
  熊本: "Kumamoto:熊本",
  大分: "Oita:大分,Beppu:別府",
  宮崎: "Miyazaki:宮崎",
  鹿児島: "Kagoshima:鹿児島",
  沖縄: "Naha:那覇,Okinawa:沖縄,Uruma:うるま,Urasoe:浦添,Ginowan:宜野湾",
};
/** 表記のゆれ（長音記号、-shi・-ku、Nishinomiya-hama など）をそろえる */
const cityKey = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f']/g, "").toLowerCase().replace(/[-\s](shi|ku|hama|city)$/, "").replace(/[-\s]/g, "");
const CITIES = new Map(
  Object.entries(PREFECTURES).flatMap(([pref, list]) =>
    list.split(",").map((x) => {
      const [en, ja] = x.split(":");
      return [cityKey(en), { pref, ja }] as const;
    }),
  ),
);

export interface AreaShare {
  name: string;
  /** まとめた都市（多い順） */
  cities: string[];
  /** 一覧に出てきた分の合計に占める割合（0〜1） */
  share: number;
  /** すべて推定値 */
  estimated: boolean;
}
const shares = (rows: { name: string; cities: string[]; listeners: number; estimated: boolean }[]): AreaShare[] => {
  const total = rows.reduce((s, r) => s + r.listeners, 0);
  return total > 0 ? [...rows].sort((a, b) => b.listeners - a.listeners).map(({ listeners, ...r }) => ({ ...r, share: listeners / total })) : [];
};

/** 国内の都道府県ごとの割合（多い順）。対応表にない都市は、そのままの名前で1行にする */
export function domesticAreas(regions: Regions | undefined): AreaShare[] {
  const by = new Map<string, { name: string; cities: string[]; listeners: number; estimated: boolean }>();
  [...(regions?.cities ?? [])]
    .filter((c) => c.code === "JP")
    .sort((a, b) => b.listeners - a.listeners)
    .forEach((c) => {
      const known = CITIES.get(cityKey(c.name));
      const name = known?.pref ?? c.name;
      const row = by.get(name) ?? { name, cities: [], listeners: 0, estimated: true };
      row.cities.push(known?.ja ?? c.name);
      row.listeners += c.listeners;
      row.estimated &&= c.estimated;
      by.set(name, row);
    });
  return shares([...by.values()]);
}

const countryName = (c: RegionCount) => {
  try {
    return new Intl.DisplayNames(["ja"], { type: "region" }).of(c.code) ?? c.name;
  } catch {
    return c.name;
  }
};
/** 国ごとの割合（多い順） */
export const countryShares = (regions: Regions | undefined): AreaShare[] =>
  shares((regions?.countries ?? []).map((c) => ({ name: countryName(c), cities: [], listeners: c.listeners, estimated: c.estimated })));

export const sharePct = (n: number) => (n < 0.01 ? "1%未満" : `${Math.round(n * 100)}%`);

/* ---------- プレイリスト ---------- */

export const PLAYLIST_PLATFORMS = { spotify: "Spotify", applemusic: "Apple Music" } as const;
export type PlaylistPlatform = keyof typeof PLAYLIST_PLATFORMS;
export interface PlaylistEntry {
  platform: PlaylistPlatform;
  id: number;
  name: string;
  owner: string;
  /** サービスの編集部が作ったもの */
  editorial: boolean;
  /** Apple Music にはない */
  followers: number | null;
  /** いちばん新しく曲が載った日 */
  addedAt: string;
  tracks: string[];
  /** 取り込みで見つけた日（はじめての取り込みでは、載った日） */
  foundAt: string;
}
const playlistKey = (p: Pick<PlaylistEntry, "platform" | "id">) => `${p.platform}:${p.id}`;

/** 前の一覧と比べて、見つけた日を決める。前からあるものは、新しい曲が増えたときだけ今日にする */
export function mergePlaylists(prev: PlaylistEntry[] | undefined, platform: PlaylistPlatform, next: Omit<PlaylistEntry, "foundAt">[], now: string, first: boolean): PlaylistEntry[] {
  const known = new Map((prev ?? []).map((p) => [playlistKey(p), p]));
  return [
    ...(prev ?? []).filter((p) => p.platform !== platform),
    ...next.map((p) => {
      const old = known.get(playlistKey(p));
      const same = old && p.tracks.every((t) => old.tracks.includes(t));
      return { ...p, foundAt: same ? old.foundAt : first ? p.addedAt : now };
    }),
  ].sort((a, b) => b.addedAt.localeCompare(a.addedAt) || (b.followers ?? 0) - (a.followers ?? 0));
}

/** まだレビューをしていないときに、新しいとみなす日数 */
const NEW_DAYS = 90;
/** 前のキャリアレビューのあとに見つかったプレイリスト */
export function newPlaylists(plan: CareerPlan, now: string): PlaylistEntry[] {
  const last = plan.reviews.filter((r) => !r.kind.includes("プラン")).map((r) => r.date).sort().at(-1);
  const since = last ?? addDays(now, -NEW_DAYS);
  return (plan.chartmetric?.playlists ?? []).filter((p) => p.foundAt > since);
}
/** 「Best of …」（Spotify 編集部・フォロワー9,610人。曲：…）のような1件分の文 */
export function playlistText(p: PlaylistEntry, maxTracks = 3): string {
  const more = p.tracks.length - maxTracks;
  return `「${p.name}」（${PLAYLIST_PLATFORMS[p.platform]}${p.editorial ? " 編集部" : `・${p.owner}`}${p.followers === null ? "" : `・フォロワー${fmt(p.followers)}人`}。曲：${p.tracks.slice(0, maxTracks).join("、")}${more > 0 ? ` ほか${more}曲` : ""}）`;
}
