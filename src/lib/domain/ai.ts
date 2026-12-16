import type { OptionDraft } from "./plan-generator";
import type { PillarKey } from "./types";

/** AI の回答は HTML ではなく、画面側で描画する構造化ブロックで返す */
export interface AiOptionView {
  key: "A" | "B" | "C";
  title: string;
  singles: string[];
  release: string | null;
  releaseName: string;
  show: string | null;
  showName: string;
  weeks: number;
  total: number;
  required: number;
  listenersTarget: number;
  goalShare: number;
  /** この進め方が合う理由（AI） */
  reason: string;
  /** 気をつけること（AI） */
  risk: string;
  /** 計算で分かる注意点 */
  facts: string;
  /** 案の組み立て方。計画を作るときに、そのまま送り返す */
  draft: OptionDraft;
}
export interface AiIdeaView {
  title: string;
  pillars: PillarKey[];
  pillarNames: string[];
  reason: string;
}
export type AiBlock =
  | { type: "text"; text: string }
  | { type: "list"; items: string[] }
  | { type: "note"; text: string }
  | { type: "options"; projectId: string; options: AiOptionView[] }
  | { type: "ideas"; artistId: string; step: number; ideas: AiIdeaView[] }
  | {
      type: "preview";
      projectId: string;
      option: "A" | "B" | "C";
      draft: OptionDraft;
      title: string;
      milestones: { date: string; label: string }[];
      taskCount: number;
      byWorkstream: { name: string; count: number }[];
      byPerson: { label: string; count: number }[];
      total: number;
      warnings: string[];
    };

/** 会話の続きで AI に渡すための、回答の文章 */
export function blocksToText(blocks: AiBlock[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case "text":
        case "note":
          return b.text;
        case "list":
          return b.items.map((x) => `- ${x}`).join("\n");
        case "ideas":
          return b.ideas.map((x) => `- 企画の案「${x.title}」：${x.reason}`).join("\n");
        case "options":
          return b.options
            .map((o) => `- 案${o.key}「${o.title}」：${[o.singles.length ? `先行曲 ${o.singles.join("・")}` : "", o.release ? `${o.releaseName}発売 ${o.release}` : "", o.show ? `公演 ${o.show} ${o.showName}` : "", `予算 ${o.total}円`].filter(Boolean).join("、")}。${o.reason}`)
            .join("\n");
        case "preview":
          return `案${b.option}「${b.title}」を計画に展開した（タスク${b.taskCount}件、予算${b.total}円）`;
      }
    })
    .join("\n");
}
