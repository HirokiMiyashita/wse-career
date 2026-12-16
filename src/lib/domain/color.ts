/** 色の読みやすさの計算（AI が選んだ色をそのまま信用せず、文字が読める組み合わせだけを使う） */

export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** WCAG のコントラスト比（1〜21） */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** その地の上で読める文字色（白か濃紺） */
export const inkOn = (bg: string) => (contrast(bg, "#ffffff") >= contrast(bg, "#0f172a") ? "#ffffff" : "#0f172a");

/** 候補のうち、その地の上で読める最初の色。どれも読めなければ fallback */
export const readableOn = (bg: string, candidates: string[], fallback: string, min = 3) => candidates.find((c) => isHex(c) && contrast(bg, c) >= min) ?? fallback;
