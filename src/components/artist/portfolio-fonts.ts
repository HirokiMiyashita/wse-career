import { Dela_Gothic_One, Noto_Serif_JP } from "next/font/google";
import type { PortfolioDesign } from "@/lib/domain/types";

/** ポートフォリオの見出しに使う書体。日本語は字数が多いので先読みせず、使われた字だけ読み込む */
const mincho = Noto_Serif_JP({ weight: ["700", "900"], subsets: ["latin"], preload: false });
const display = Dela_Gothic_One({ weight: "400", subsets: ["latin"], preload: false });

export const HEADING_FONT: Record<PortfolioDesign["font"], string> = {
  gothic: "font-black tracking-tight",
  mincho: `${mincho.className} font-black`,
  display: `${display.className} font-normal`,
};
