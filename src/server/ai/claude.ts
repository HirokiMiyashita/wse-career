import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { SCENARIOS, type Proposal } from "@/lib/domain/growth";

/**
 * Claude を使った読み取り（明細書・請求書の内訳、アーティストのインタビュー）と、目標の案のおすすめ。
 * 認証は ANTHROPIC_API_KEY（サーバー専用）。結果はすべて「案」で、人が確認してから保存する。
 */

/** 使うモデル。ANTHROPIC_MODEL で変えられる */
const MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5";
/** 1回に読み込めるファイルの上限（API のリクエスト上限 32MB に対して、base64 で膨らむ分の余裕を見る） */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

type DocBlock = Anthropic.Beta.BetaContentBlockParam;

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

/** アップロードされたファイルを、Claude に渡す内容に変える（PDF・画像・テキスト） */
async function fileToBlock(file: File): Promise<DocBlock> {
  if (file.size > MAX_FILE_BYTES) throw new ORPCError("BAD_REQUEST", { message: "ファイルが大きすぎます（20MBまで）" });
  const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
  if (type === "application/pdf") {
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data }, title: file.name };
  }
  if ((IMAGE_TYPES as readonly string[]).includes(type)) {
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return { type: "image", source: { type: "base64", media_type: type as ImageType, data } };
  }
  if (type.startsWith("text/") || /\.(txt|md|csv)$/i.test(file.name)) {
    return { type: "text", text: `【${file.name}】\n${await file.text()}` };
  }
  throw new ORPCError("BAD_REQUEST", { message: "PDF・画像（PNG/JPEG）・テキストのファイルを選んでください" });
}

/** 構造化した結果を1回で受け取る。失敗はすべて画面に出せる日本語のエラーにする */
async function ask<T extends z.ZodType>(schema: T, system: string, content: DocBlock[], effort: "low" | "medium" | "high"): Promise<z.infer<T>> {
  let client: Anthropic;
  try {
    client = new Anthropic();
  } catch {
    throw new ORPCError("PRECONDITION_FAILED", { message: "AIを使う設定がありません（サーバーに ANTHROPIC_API_KEY を設定してください）" });
  }
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      output_config: { effort, format: betaZodOutputFormat(schema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal") throw new ORPCError("BAD_REQUEST", { message: "AIがこの内容を読み取れませんでした" });
    if (res.stop_reason === "max_tokens") throw new ORPCError("BAD_REQUEST", { message: "内容が長すぎて読み取りきれませんでした。ファイルを分けて読み込んでください" });
    if (!res.parsed_output) throw new ORPCError("INTERNAL_SERVER_ERROR", { message: "AIの結果を読み取れませんでした。もう一度試してください" });
    return res.parsed_output as z.infer<T>;
  } catch (e) {
    if (e instanceof ORPCError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new ORPCError("PRECONDITION_FAILED", { message: "AIの認証に失敗しました（ANTHROPIC_API_KEY を確認してください）" });
    }
    if (e instanceof Anthropic.RateLimitError) throw new ORPCError("TOO_MANY_REQUESTS", { message: "AIが混み合っています。少し待ってからもう一度試してください" });
    if (e instanceof Anthropic.BadRequestError) throw new ORPCError("BAD_REQUEST", { message: `AIがファイルを読めませんでした（${e.message}）` });
    if (e instanceof Anthropic.APIError) throw new ORPCError("BAD_GATEWAY", { message: `AIの呼び出しに失敗しました（${e.status ?? "接続エラー"}）` });
    if (e instanceof Error && /credentials|api key|apiKey/i.test(e.message)) {
      throw new ORPCError("PRECONDITION_FAILED", { message: "AIを使う設定がありません（サーバーに ANTHROPIC_API_KEY を設定してください）" });
    }
    throw e;
  }
}

/* ---------- 明細書・請求書の内訳 ---------- */

const breakdownSchema = z.object({
  issuer: z.string().describe("発行元（制作会社・事務所など）。読み取れなければ空文字"),
  total: z.number().nullable().describe("書類に書かれた合計金額（円）。なければ null"),
  taxNote: z.string().describe("金額が税込か税抜か、消費税の扱い。分からなければ空文字"),
  items: z
    .array(
      z.object({
        label: z.string().describe("内容（例：ディレクター費、ロケ地使用料、エキストラ 10名）"),
        vendor: z.string().describe("依頼先・担当者の名前。書類から分からなければ空文字"),
        amount: z.number().describe("金額（円）。値引きはマイナス"),
        note: z.string().describe("数量・単価・日数などの補足。なければ空文字"),
      }),
    )
    .describe("明細の行。小計・合計・消費税の行は含めない"),
});
export type BreakdownDraft = z.infer<typeof breakdownSchema>;

export async function readBreakdown(file: File, ctx: { category: string; item: string; plan: number | null }): Promise<BreakdownDraft> {
  const doc = await fileToBlock(file);
  return ask(
    breakdownSchema,
    [
      "あなたは音楽事務所の制作費の記録を手伝います。納品後に届いた明細書・請求書・見積書から、費用の内訳を読み取ります。",
      "目的は振り返りです。あとで別のアーティストの企画で予算を組むときに「どこに・誰に・何に・いくらかかったか」が分かるようにします。",
      "書類に書かれている行をそのまま拾い、推測で行や金額を足さないでください。依頼先・担当者（ディレクター、カメラマン、スタジオ名など）が書かれていれば vendor に入れます。",
      "小計・合計・消費税の行は items に含めず、合計は total に入れます。",
    ].join("\n"),
    [doc, { type: "text", text: `この書類は、予算の「${ctx.category}・${ctx.item}」${ctx.plan ? `（予算 ${ctx.plan.toLocaleString()}円）` : ""}の明細です。内訳を読み取ってください。` }],
    "medium",
  );
}

/* ---------- アーティストのインタビュー ---------- */

const interviewSchema = z.object({
  summary: z.string().describe("インタビュー全体の要約。本人の言葉を活かし、400〜700字"),
  purpose: z
    .string()
    .describe("何のために音楽をやっているか。売れたい・食べていきたいではなく、この音楽を通して何がしたいのか。本人の言葉を活かした1〜2文"),
  core: z.string().describe("アーティストとしての核。どんな魂・意義を持って音楽をやっているか。2〜3文"),
  persona: z.string().describe("どんな人間・どんなアーティストになりたいか。2〜3文"),
  values: z.array(z.string()).describe("本人が大切にしていること。3〜5個、それぞれ短く"),
  keywords: z.array(z.string()).describe("計画の基盤になるキーワード。3〜6個、それぞれ数語"),
  want: z.string().describe("本人が大事にしたいこと（ヒアリングメモ用。1〜3文）"),
  worry: z.string().describe("不安・課題に感じていること（ヒアリングメモ用。1〜3文）。語られていなければ空文字"),
  visionIdeas: z.array(z.string()).describe("目指す姿の案を3つ。売上ではなく、本人がどんなアーティストになっているかを1文で"),
  name: z.string().describe("インタビューを受けたアーティスト本人の活動名。書かれている表記のまま。ファイル名からも判断してよい。分からなければ空文字"),
  role: z.string().describe("活動内容（例：ラッパー／トラックメイカー）。分からなければ空文字"),
  base: z.string().describe("活動の拠点の地名。分からなければ空文字"),
});
export type InterviewDraft = z.infer<typeof interviewSchema>;

export async function readInterview(input: { file?: File; text?: string; artistName?: string; horizon?: string }): Promise<InterviewDraft> {
  const blocks: DocBlock[] = [];
  if (input.file) blocks.push(await fileToBlock(input.file), { type: "text", text: `ファイル名：${input.file.name}` });
  if (input.text?.trim()) blocks.push({ type: "text", text: `【インタビュー】\n${input.text.trim()}` });
  if (!blocks.length) throw new ORPCError("BAD_REQUEST", { message: "インタビューの文章を貼り付けるか、ファイルを選んでください" });
  blocks.push({
    type: "text",
    text: `${input.artistName ? `アーティスト「${input.artistName}」の` : ""}インタビューです。キャリアプランとポートフォリオの下書きを作ってください。${input.horizon ? `目指す姿は${input.horizon}の時点の姿です。` : ""}`,
  });
  return ask(
    interviewSchema,
    [
      "あなたは音楽事務所のマネージャーと一緒に、所属アーティストのキャリアプランを作ります。",
      "アーティスト本人へのインタビュー（数十問の質問と回答）を読み、本人が何のために音楽をやっているのか、どんなアーティスト・人間になりたいのかを導き出します。",
      "書くのは下書きで、マネージャーと本人が確認して直します。本人が語っていないことを作らず、本人の言葉や言い回しをできるだけ活かしてください。",
      "数値の目標は作りません。",
    ].join("\n"),
    blocks,
    "medium",
  );
}

/* ---------- 月間リスナーの目標のおすすめ ---------- */

const growthAdviceSchema = z.object({
  scenario: z.enum(["steady", "standard", "stretch"]).describe("本人に一番合う案。堅実=steady、標準=standard、挑戦=stretch"),
  reason: z.string().describe("その案が本人に合う理由。本人の言葉や状況を根拠に、2〜3文"),
  whyNot: z.string().describe("ほかの2案をすすめない理由。1〜2文"),
  conditions: z.array(z.string()).describe("この案を実現するために、本人とマネージャーが確かめておくこと。2〜3個、それぞれ1文"),
});
export type GrowthAdvice = z.infer<typeof growthAdviceSchema>;

export interface GrowthAdviceInput {
  artistName: string;
  listeners: number;
  proposals: Proposal[];
  vision: string;
  purpose: string;
  interview: string;
  want: string;
  worry: string;
}

/** 計算済みの3案から、本人に合うものを1つすすめる。数字は渡したものだけを使わせ、作らせない */
export async function adviseGrowth(input: GrowthAdviceInput): Promise<GrowthAdvice> {
  const plans = input.proposals.map((p) => {
    const s = SCENARIOS.find((x) => x.key === p.scenario);
    return `- ${s?.label}（${p.scenario}・${s?.hint}）：${p.points.map((x) => `${x.date.slice(0, 4)}年末 ${x.value.toLocaleString("ja-JP")}人`).join("、")}`;
  });
  const about = [
    ["目指す姿", input.vision],
    ["何のために音楽をやっているか", input.purpose],
    ["本人が大事にしたいこと", input.want],
    ["不安・課題", input.worry],
    ["インタビューの要約", input.interview],
  ].filter(([, v]) => v.trim());
  return ask(
    growthAdviceSchema,
    [
      "あなたは音楽事務所のマネージャーと一緒に、所属アーティストのキャリアプランを作ります。",
      "Spotify の月間リスナーの目標として、似たアーティストの実際の伸び方から計算した3つの案があります。本人の考えや状況に照らして、一番合う案を1つすすめてください。決めるのはマネージャーと本人です。",
      "数字は渡したものだけを使い、新しい目標値・割合・動員数などを作らないでください。本人が語っていないことを、語ったように書かないでください。",
      "高い案が良い案とは限りません。制作のペース、続けられるか、本人が大事にしていることと合うかで選びます。判断の材料が少ないときは、そのことを reason に書いてください。",
      "文章には steady などの英語の名前を使わず、堅実・標準・挑戦と書きます。",
    ].join("\n"),
    [
      {
        type: "text",
        text: [`アーティスト：${input.artistName}`, `いまの月間リスナー：${input.listeners.toLocaleString("ja-JP")}人`, "", "【3つの案】", ...plans, "", ...about.map(([k, v]) => `【${k}】\n${v}\n`)].join("\n"),
      },
    ],
    "medium",
  );
}
