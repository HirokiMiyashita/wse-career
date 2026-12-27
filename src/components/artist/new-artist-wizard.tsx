"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { addDays, fmt, formatKpi, formatNow, today } from "@/lib/domain/calc";
import { DEFAULT_BENCHMARKS, type Benchmarks, SCOPE_LEVELS, type ScopeItem, defaultScopeItems, scopeFromItems } from "@/lib/domain/constants";
import { SCENARIOS, type ListenersPath } from "@/lib/domain/growth";
import { isListenersKpi, type InterviewInference, type PillarKey, type ScopeLevel } from "@/lib/domain/types";
import { Note, Pill } from "@/components/app/ui";
import { useToast } from "@/components/app/overlay";
import { Chip, Field } from "@/components/project/new-project-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChartmetricSearch } from "./chartmetric-fetch";
import { GrowthPicker, type PeerSet } from "./growth-picker";
import { MonthlyTargets } from "./monthly-targets";
import { goalKey, goalsFromInputs, proposeStepGoals } from "@/lib/domain/step-goals";
import { InferredNote, InterviewImport, type InterviewResult } from "./interview-import";

/** プランの期間（年） */
const YEARS = [1, 2, 3, 5];
const STEPS = ["基本情報", "現在地", "目指す姿", "柱と指標", "ステップ", "最初の企画と確定"];

/** 各ステップの冒頭に出す説明。「何を決めるか」と「決めたものがどこで使われるか」 */
const STEP_WHY: { what: string; use: string[] }[] = [
  {
    what: "誰のプランかと、WSがどこまで手伝うかを決めます。インタビューがあれば、ここで読み込みます。",
    use: ["インタビューは、このあとAIが目指す姿・ステップ・ポートフォリオの下書きを作るときの材料になります", "名前と活動内容は、プランの画面とポートフォリオ（公開ページ）に出ます", "業務範囲は、企画のタスクの担当を決めるときに「WSの担当外です」などの注意を出すのに使います"],
  },
  {
    what: "いまの数値（出発点）と、本人の考え・不安を残します。",
    use: ["数値は、柱の目標に対して「いまどこまで来たか」を測る出発点になります", "月間リスナーは、似たアーティストの伸びから目標の案を出すのに使います", "ヒアリングメモは、AIの下書きの材料になります。不安・課題は、早い時期のステップで手当てするように使います"],
  },
  {
    what: "期限の時点で、本人がどんなアーティストになっているかを言葉で決めます（売上や数字ではなく、定性的なゴール）。",
    use: ["本人とWSが合意する、プランの中心になります", "次の「柱と指標」は、この姿を数字で測れるように分けたものです", "「ステップ」は、ここに向かって時期ごとに進む道のりです", "「何のために音楽をやっているか」は、迷ったときの判断の軸として残し、ポートフォリオにも出ます"],
  },
  {
    what: "目指す姿を4つの柱に分け、それぞれ数字の目標を決めます（定量的なゴール）。名前・中身・指標は自由に変えられます。",
    use: ["プランの画面とホームで、柱ごとの進み具合（いま → 目標）として表示されます", "企画の振り返りで出た結果は、柱の数値に反映されます", "キャリアレビューでは、柱の進み具合を本人と確認して、プランを見直します"],
  },
  {
    what: "いまから目指す姿までを時期で区切り、時期ごとにやることと、重点を置く柱を決めます（途中の目標）。",
    use: ["企画は、必ずどれかのステップから作ります。ステップは「この企画は何のためにやるか」の根拠になります", "ホームと本人の画面に、日付から「いまのステップ」が出ます", "重点を置く柱は、その時期の企画でどの数字を伸ばすかの目安になります"],
  },
  {
    what: "最初の企画を作るかと、本人と合意する打ち合わせの日を決めて保存します。",
    use: ["保存すると「判断待ち」に「キャリアプランの合意」が入り、本人とWSの確認がそろうとプランが確定します", "最初の企画は、1つめのステップのための企画として作られます"],
  },
];
/** 現在地の入力欄 */
const NOW_FIELDS = [
  ["listeners", "月間リスナー", "人", "例：6500"],
  ["live", "ライブの最大動員", "人", "例：120"],
  ["works", "これまでのEP・アルバム", "作", "例：1"],
  ["releases", "直近1年のリリース曲数", "曲", "例：3"],
  ["money", "直近1年の活動収支", "万円", "例：-20"],
] as const;
type NowKey = (typeof NOW_FIELDS)[number][0];
interface KpiDraft {
  /** 「いま」を、現在地のどの欄から取ったか */
  from?: NowKey;
  unset?: boolean;
  label: string;
  base: number;
  now: number;
  target: string;
  unit: string;
  note?: string;
  /** 自動で入れた目標。target がこのままなら、人が直していないので入れ直してよい */
  auto?: string;
}
interface PillarDraft {
  id: PillarKey;
  name: string;
  goal: string;
  kpis: KpiDraft[];
}
interface StepDraft {
  label: string;
  text: string;
  focus: PillarKey[];
  /** この時期の終わりの数字の目標（goalKey → 入力中の文字）。最後の時期は持たない（柱の目標そのもの） */
  goals: Record<string, string>;
  /** 自動で入れた目標。goals がこのままなら、人が直していないので入れ直してよい */
  goalsAuto: Record<string, string>;
}
interface Form {
  name: string;
  role: string;
  base: string;
  scope: Record<string, ScopeLevel>;
  now: { listeners: string; live: string; works: string; releases: string; money: string };
  /** インタビューで本人が挙げた数字。現在地の欄に案として入れ、どの言葉から取ったかを見せる */
  nowFrom: Partial<Record<NowKey, { value: string; quote: string }>>;
  /** Chartmetric で選んだ本人 */
  chartmetric: { id: number; name: string } | null;
  peerSet: PeerSet | null;
  listenersPath: ListenersPath | null;
  memo: { want: string; worry: string };
  /** 何のために音楽をやっているか */
  purpose: string;
  /** purpose を AI が推測して入れたまま（人が直したら false） */
  purposeInferred: boolean;
  /** 目指す姿の案ごとの「目的とのつながり」（案の文 → 理由） */
  ideaWhy: Record<string, string>;
  /** 目指す姿の画面に入って、1・2・3・5年の案を AI に逆算で作らせたか */
  laddered: boolean;
  interview: { summary: string; source: string; inferred?: InterviewInference[] } | null;
  portfolio: { core: string; persona: string; values: string[]; keywords: string[] } | null;
  years: number;
  vision: string;
  visionIdeas: string[] | null;
  pillars: PillarDraft[] | null;
  steps: StepDraft[] | null;
  /** いま選んでいない期間の、入力途中の内容 */
  byYears: Record<number, Pick<Form, "vision" | "visionIdeas" | "steps">>;
  first: { make: boolean; title: string; types: string[] };
  reviewDate: string;
}

const initial = (scopeItems: ScopeItem[]): Form => ({
  name: "",
  role: "",
  base: "",
  scope: scopeFromItems(scopeItems),
  now: { listeners: "", live: "", works: "", releases: "", money: "" },
  nowFrom: {},
  chartmetric: null,
  peerSet: null,
  listenersPath: null,
  memo: { want: "", worry: "" },
  purpose: "",
  purposeInferred: false,
  ideaWhy: {},
  laddered: false,
  interview: null,
  portfolio: null,
  years: 3,
  vision: "",
  visionIdeas: null,
  pillars: null,
  steps: null,
  byYears: {},
  first: { make: true, title: "", types: ["EP", "企画ライブ"] },
  reviewDate: addDays(today(), 14),
});

const num = (v: string) => Number(v) || 0;
const startYear = () => Number(today().slice(0, 4)) + 1;

/** 現在地の欄から、指標の「いま」を作る。空欄は 0 ではなく「未入力」にする */
const nowOf = (f: Form, from: NowKey) => ({ from, base: num(f.now[from]), now: num(f.now[from]), unset: f.now[from].trim() === "" });

function pillarTemplate(f: Form): PillarDraft[] {
  return [
    { id: "work", name: "作品", goal: "名刺代わりになる作品を持つ", kpis: [{ label: "EP・アルバム", ...nowOf(f, "works"), target: "", unit: "作" }] },
    { id: "live", name: "ライブ", goal: "ワンマンが成立する動員をつくる", kpis: [{ label: "ワンマン・企画ライブ最大動員", ...nowOf(f, "live"), target: "", unit: "人" }] },
    { id: "fan", name: "リスナー", goal: "聴いてくれる人を広げる", kpis: [{ label: "月間リスナー", ...nowOf(f, "listeners"), target: "", unit: "人" }] },
    {
      id: "base",
      name: "活動基盤",
      goal: "制作と活動を無理なく続けられる",
      kpis: [
        { label: "年間リリース曲数", ...nowOf(f, "releases"), target: "", unit: "曲" },
        { label: "年間の活動収支", ...nowOf(f, "money"), target: "", unit: "万円" },
      ],
    },
  ];
}
/** 現在地の欄に、人が入れた値があるか（空欄と、インタビューから入れたままの値は「人が入れた」に数えない） */
const typed = (f: Form, k: NowKey) => f.now[k].trim() !== "" && f.now[k] !== f.nowFrom[k]?.value;
/** 現在地や期間を直して戻ってきたとき、指標の「いま」を合わせ、古い前提で選んだ月間リスナーの案を外す */
function syncNow(f: Form, horizonYear: number): Form {
  const pillars = f.pillars?.map((p) => ({ ...p, kpis: p.kpis.map((k) => (k.from ? { ...k, ...nowOf(f, k.from) } : k)) })) ?? null;
  const path = f.listenersPath;
  if (!path || (path.base.value === num(f.now.listeners) && path.points.at(-1)?.date === `${horizonYear}-12-31`)) return { ...f, pillars };
  return {
    ...f,
    listenersPath: null,
    pillars: pillars?.map((p) => ({ ...p, kpis: p.kpis.map((k) => (isListenersKpi(k) ? { ...k, target: "", note: "現在地か期間が変わったため、候補を選び直してください" } : k)) })) ?? null,
  };
}
/** インタビューで本人が挙げた数字と、その出どころの言葉。欄に入っている値と違うときは、そのことも出す */
function StatedNumbers({ f }: { f: Form }) {
  const rows = NOW_FIELDS.flatMap(([k, label, unit]) => (f.nowFrom[k] ? [{ k, label, unit, ...f.nowFrom[k] }] : []));
  if (!rows.length) return null;
  return (
    <Note className="mt-3">
      <b>インタビューで本人が挙げた数字（{rows.length}）</b>
      <div>空いていた欄に入れました。本人の言葉どおりか確かめて、違うところは直してください。</div>
      <ul className="mt-1 list-disc pl-5">
        {rows.map((r) => (
          <li key={r.k}>
            <b>
              {r.label}：{r.value}
              {r.unit}
            </b>
            　「{r.quote}」
            {f.now[r.k] !== r.value && <span className="ml-1 font-semibold text-amber-700">（欄の値は {f.now[r.k] === "" ? "空欄" : `${f.now[r.k]}${r.unit}`} です）</span>}
          </li>
        ))}
      </ul>
    </Note>
  );
}
function stepsTemplate(f: Form): StepDraft[] {
  const y = startYear();
  const labels = f.years === 1 ? [`${y}前半`, `${y}後半`] : Array.from({ length: f.years }, (_, i) => String(y + i));
  return labels.map((label, i) => ({ label, text: "", focus: i === 0 ? ["work", "live"] : i === labels.length - 1 ? ["live", "base"] : ["fan", "live"], goals: {}, goalsAuto: {} }));
}
/** 柱の目標から、途中の時期の目標の案を入れる。force でなければ、空欄と自動で入れたまま直していない欄だけ */
function fillStepGoals(f: Form, horizonYear: number, force = false): StepDraft[] | null {
  if (!f.steps || !f.pillars) return f.steps;
  const props = proposeStepGoals({
    pillars: f.pillars.map((p) => ({ id: p.id, kpis: p.kpis.map((k) => ({ ...k, target: k.target === "" ? NaN : num(k.target) })) })),
    steps: f.steps,
    horizonYear,
    path: f.listenersPath,
    today: today(),
  });
  return f.steps.map((s, i) => {
    const prop = props[i];
    if (!prop) return { ...s, goals: {}, goalsAuto: {} };
    const goals: Record<string, string> = {};
    const goalsAuto: Record<string, string> = {};
    for (const [key, v] of Object.entries(prop)) {
      const cur = s.goals[key];
      const untouched = cur === undefined || cur === "" || cur === s.goalsAuto[key];
      goals[key] = force || untouched ? String(v) : cur;
      if (force || untouched) goalsAuto[key] = String(v);
    }
    // 案が出せない指標（いまが未入力など）でも、人が入れた値は残す
    for (const [key, v] of Object.entries(s.goals)) if (!(key in goals) && v !== s.goalsAuto[key]) goals[key] = v;
    return { ...s, goals, goalsAuto };
  });
}

export function NewArtistWizard({ bm = DEFAULT_BENCHMARKS, scopeItems = defaultScopeItems() }: { bm?: Benchmarks; scopeItems?: ScopeItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<Form>(() => initial(scopeItems));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<{ field: string; msg: string } | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [drafting, setDrafting] = useState<"vision" | "steps" | null>(null);
  /** 目指す姿の画面に入ったときに、4つの期間の案をまとめて作っているところ */
  const [ladder, setLadder] = useState(false);
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const horizonYear = Number(today().slice(0, 4)) + f.years;
  const baseYear = horizonYear - f.years;
  /** プランの期限より前の節目（5年のプランなら1・2・3年後）。それぞれの年末に目指す姿を持つ */
  const milestones = YEARS.filter((y) => y < f.years);
  const visionOf = (y: number) => (y === f.years ? f.vision : (f.byYears[y]?.vision ?? ""));
  const ideasOf = (y: number) => (y === f.years ? f.visionIdeas : (f.byYears[y]?.visionIdeas ?? null));
  const setVisionOf = (y: number, vision: string) =>
    setF((x) => (y === x.years ? { ...x, vision } : { ...x, byYears: { ...x.byYears, [y]: { ...(x.byYears[y] ?? { visionIdeas: null, steps: null }), vision } } }));
  /** ステップ（「2028」など）の終わりに目指す姿。節目の年でなければ空 */
  const stepVision = (label: string) => {
    const y = Number(label) - baseYear;
    return milestones.includes(y) ? visionOf(y).trim() : "";
  };
  const canDraft = [f.purpose, f.interview?.summary ?? "", f.memo.want, f.memo.worry].some((x) => x.trim());
  const listenersTarget = num(f.pillars?.flatMap((p) => p.kpis).find(isListenersKpi)?.target ?? "");

  const errorOf = (i: number) =>
    i === 0 && !f.name.trim()
      ? { field: "name", msg: "アーティスト名を入力してください" }
      : i === 2 && !f.vision.trim()
        ? { field: "vision", msg: "目指す姿を入力してください（AIに案を出してもらい、そこから選ぶこともできます）" }
        : null;

  function go(target: number) {
    for (let k = 0; k < target; k++) {
      const e = errorOf(k);
      if (e) {
        setError(e);
        setStep(k);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    }
    setError(null);
    setF((x) => {
      let next = x;
      if (target >= 3) next = syncNow(next, horizonYear);
      if (target >= 3 && !next.pillars) next = { ...next, pillars: pillarTemplate(next) };
      if (target >= 4 && (!next.steps || next.steps.length !== (next.years === 1 ? 2 : next.years))) next = { ...next, steps: stepsTemplate(next) };
      if (target >= 4) next = { ...next, steps: fillStepGoals(next, Number(today().slice(0, 4)) + next.years) };
      if (target >= 5 && !next.first.title) next = { ...next, first: { ...next.first, title: `${next.first.types.join("と")}（${next.steps?.[0]?.label ?? "最初"}）` } };
      return next;
    });
    setStep(target);
    window.scrollTo({ top: 0 });
    if (target === 2) void ladderVisions(false);
  }

  function sample() {
    set({
      name: "RIKU（仮）",
      role: "ラッパー／トラックメイカー",
      base: "川崎",
      now: { listeners: "6500", live: "120", works: "1", releases: "3", money: "-20" },
      memo: { want: "自分でトラックも作るスタイルを崩さない。地元の仲間と一緒に大きくなりたい", worry: "制作に時間がかかり、リリースの間隔が空きがち" },
    });
    toast("サンプルを入力しました");
  }

  /** インタビューの読み取り結果を、空いている欄に入れる（入力済みの欄は残す） */
  function applyInterview(r: InterviewResult) {
    const nowFrom: Form["nowFrom"] = Object.fromEntries(r.numbers.map((n) => [n.field, { value: String(n.value), quote: n.quote }]));
    const apply = (x: Form): Form => ({
      ...x,
      name: x.name.trim() ? x.name : r.name.trim(),
      role: x.role || r.role,
      base: x.base || r.base,
      memo: { want: x.memo.want || r.want, worry: x.memo.worry || r.worry },
      purpose: r.purpose,
      visionIdeas: r.visionIdeas.length ? r.visionIdeas : x.visionIdeas,
      interview: { summary: r.summary, source: r.source, inferred: r.inferred },
      portfolio: { core: r.core, persona: r.persona, values: r.values, keywords: r.keywords },
    });
    setF((x) => {
      // 数字は、空欄か、前に読んだインタビューの値のままの欄にだけ入れる（人が入れた値と Chartmetric の値は残す）
      const now = { ...x.now };
      for (const [k] of NOW_FIELDS) {
        const untouched = now[k].trim() === "" || now[k] === x.nowFrom[k]?.value;
        if (untouched) now[k] = nowFrom[k]?.value ?? "";
      }
      return syncNow({ ...apply(x), now, nowFrom }, horizonYear);
    });
    setError(null);
    const nums = r.numbers.length ? `本人が挙げた数字が${r.numbers.length}件ありました（「現在地」で確かめてください）。` : "";
    toast(r.inferred.length ? `インタビューから下書きを作りました。${nums}${r.inferred.length}項目はAIの推測です。本人に確かめてください` : `インタビューから下書きを作りました。${nums}各ステップで確認・修正してください`);
  }

  /** Chartmetric で本人を選び、現在地の数値を入れる。作品数・曲数は入力済みなら残す */
  async function pickChartmetric(c: { id: number; name: string }) {
    setReading(true);
    try {
      const r = await client.artists.currentNumbers({ chartmetricId: c.id });
      setF((x) => ({
        ...x,
        chartmetric: { id: c.id, name: c.name },
        now: {
          ...x.now,
          listeners: r.listeners ? String(r.listeners.value) : x.now.listeners,
          // 人が入れた値は残す。インタビューから入れたままの値は、Chartmetric の実数に置き換える
          works: typed(x, "works") ? x.now.works : r.works === null ? x.now.works : String(r.works),
          releases: typed(x, "releases") ? x.now.releases : String(r.releases),
        },
      }));
      toast(r.listeners ? `${c.name} の数値を入れました。確認して、違うところは直してください` : `${c.name} を選びました。最近30日の月間リスナーがないため、手で入れてください`);
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "取得できませんでした"}`);
    } finally {
      setReading(false);
    }
  }

  function pickPath(path: ListenersPath) {
    const label = SCENARIOS.find((s) => s.key === path.scenario)?.label;
    const target = String(path.points[path.points.length - 1].value);
    setF((x) => {
      const withListeners = x.pillars?.map((p) => ({ ...p, kpis: p.kpis.map((k) => (isListenersKpi(k) ? { ...k, target, note: `${label}の案：似たアーティスト${path.basis.peers.length}人の伸び方から計算` } : k)) })) ?? null;
      // ほかの目標も、空欄なら案を入れる（動員は月間リスナーの目標から計算するので、選び直したら入れ直す）
      return { ...x, listenersPath: path, pillars: withListeners && fillTargets(withListeners, x.years).pillars };
    });
  }

  /** 期間ごとに別のプランとして扱い、目指す姿・案・ステップは期間を切り替えても混ぜない */
  function pickYears(years: number) {
    setF((x) => {
      if (x.years === years) return x;
      const { vision, visionIdeas, steps } = x;
      const next = x.byYears[years] ?? { vision: "", visionIdeas: null, steps: null };
      return { ...x, years, ...next, byYears: { ...x.byYears, [x.years]: { vision, visionIdeas, steps } } };
    });
  }

  /** AI に下書きを頼むときに渡す、本人についての情報 */
  const about = () => ({ ...aboutBase(), horizon: `${horizonYear}年末` });
  const aboutBase = () => ({
    artistName: f.name,
    role: f.role,
    base: f.base,
    purpose: f.purpose,
    interview: f.interview?.summary ?? "",
    ...f.memo,
    numbers: NOW_FIELDS.flatMap(([k, label, unit]) => (f.now[k] === "" ? [] : [`${label} ${fmt(num(f.now[k]))}${unit}`])),
  });

  async function draft(kind: "vision" | "steps", fn: () => Promise<void>) {
    setDrafting(kind);
    try {
      await fn();
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "下書きを作れませんでした"}`);
    } finally {
      setDrafting(null);
    }
  }

  /**
   * 1・2・3・5年の目指す姿の案を、「何のために音楽をやっているか」から逆算して AI にまとめて作らせる。
   * 目指す姿の画面に初めて入ったときに自動で、以降は「案を出し直す」で呼ぶ。
   * 目指す姿は、空か、前の案のまま直していない期間だけ新しい案1に入れ替える（人が書いたものは残す）。
   * 目的が空なら、AI が推測した目的を入れる（推測だと表示する）。
   */
  async function ladderVisions(force: boolean) {
    // 前に入っている案（インタビューから読んだ案など）は、目指す姿が空なら案1を入れておく（AI が失敗したときの代わり）
    setF((x) => {
      let next = x.visionIdeas?.length && !x.vision.trim() ? { ...x, vision: x.visionIdeas[0] } : x;
      for (const y of YEARS) {
        const cur = next.byYears[y];
        if (y !== next.years && cur?.visionIdeas?.length && !cur.vision.trim()) next = { ...next, byYears: { ...next.byYears, [y]: { ...cur, vision: cur.visionIdeas[0] } } };
      }
      return next;
    });
    if (!canDraft || ladder || drafting || (f.laddered && !force)) return;
    const base = Number(today().slice(0, 4));
    setLadder(true);
    try {
      const r = await client.artists.draftVisionLadder({ ...aboutBase(), horizons: YEARS.map((y) => `${base + y}年末（${y}年後）`) });
      setF((x) => {
        let next: Form = { ...x, laddered: true, ideaWhy: { ...x.ideaWhy } };
        if (!x.purpose.trim() && r.purposeInferred) next = { ...next, purpose: r.purpose, purposeInferred: true };
        YEARS.forEach((y, i) => {
          const got = r.ideas[i];
          if (!got?.length) return;
          got.forEach((g) => (next.ideaWhy[g.text] = g.why));
          const texts = got.map((g) => g.text);
          const cur = next.years === y ? { vision: next.vision, visionIdeas: next.visionIdeas, steps: next.steps } : (next.byYears[y] ?? { vision: "", visionIdeas: null, steps: null });
          const untouched = !cur.vision.trim() || !!cur.visionIdeas?.includes(cur.vision);
          const upd = { ...cur, visionIdeas: texts, vision: untouched ? texts[0] : cur.vision };
          next = next.years === y ? { ...next, ...upd } : { ...next, byYears: { ...next.byYears, [y]: upd } };
        });
        return next;
      });
      toast(
        !f.purpose.trim() && r.purposeInferred
          ? "目的をインタビューなどから推測し、そこから逆算した1・2・3・5年の目指す姿の案を入れました。本人と確かめてください"
          : "目的から逆算した、1・2・3・5年それぞれの目指す姿の案を入れました。本人と確かめて、選び直すか書き換えてください",
      );
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "目指す姿の案を作れませんでした"}（「案を出し直す」から作り直せます）`);
    } finally {
      setLadder(false);
    }
  }

  /** 月間リスナー以外の目標の案を、空欄（と自動で入れたまま直していない欄）に入れる */
  function fillTargets(src: PillarDraft[], years: number): { pillars: PillarDraft[]; listenersTarget: number } {
    const pillars: PillarDraft[] = src.map((p) => ({ ...p, kpis: p.kpis.map((k) => ({ ...k })) }));
    const fan = pillars.find((p) => p.id === "fan")?.kpis[0];
    const listenersTarget = fan ? num(fan.target) : 0;
    pillars.forEach((p) =>
      p.kpis.forEach((k) => {
        if (isListenersKpi(k)) return;
        let t: number | null = null;
        let why = "";
        if (/動員/.test(k.label)) {
          if (!listenersTarget) return; // 月間リスナーの目標が決まるまでは計算できない
          const conv = Math.round(((bm.convMin + bm.convMax) / 2) * 100) / 100;
          t = Math.max(k.now + 50, Math.round((listenersTarget * conv) / 100 / 10) * 10);
          why = `目標の月間リスナー${fmt(listenersTarget)}人 × ライブ転換率${conv}%（社内実績${bm.convMin}〜${bm.convMax}%の中間）`;
        } else if (/EP|アルバム|作品/.test(k.label)) {
          if (k.unset) return; // いまの数が分からないと、何作目を目指すか決められない
          t = k.now + years;
          why = "年1作のペース";
        } else if (/曲数/.test(k.label)) {
          t = Math.max(k.now + 2, 6);
          why = "連続配信の実績（年6曲以上で認知が伸びた）";
        } else if (/収支/.test(k.label)) {
          t = 0;
          why = "赤字にしない（続けられるか）";
        }
        if (t === null) return;
        if (k.target !== "" && k.target !== k.auto) return; // 人が入れた・直した目標は変えない
        k.target = String(t);
        k.auto = k.target;
        k.note = `案：${why}`;
      }),
    );
    return { pillars, listenersTarget };
  }

  function aiTargets() {
    if (!f.pillars) return;
    const { pillars, listenersTarget } = fillTargets(f.pillars, f.years);
    set({ pillars });
    toast(listenersTarget ? "空欄の目標に案を入れました" : "空欄の目標に案を入れました。動員は、月間リスナーの目標を決めてからもう一度押すと入ります");
  }

  /** 時期ごとの指標の一覧（柱の順） */
  const goalKpis = () => (f.pillars ?? []).flatMap((p) => p.kpis.filter((k) => k.label.trim()).map((k) => ({ pillar: p.id, k, key: goalKey(p.id, k.label) })));
  /** i 番目の時期の終わりの目標を、AI に渡す文の形で */
  const goalLines = (i: number) =>
    goalKpis().flatMap(({ k, key }) => {
      const last = i === (f.steps?.length ?? 0) - 1;
      const v = last ? k.target : (f.steps?.[i]?.goals[key] ?? "");
      return v === "" ? [] : [`${k.label} ${formatKpi(num(v), k.unit)}`];
    });

  const aiSteps = () =>
    draft("steps", async () => {
      if (!f.steps || !f.pillars) return;
      const years = f.years;
      const drafts = await client.artists.draftSteps({
        ...about(),
        vision: f.vision,
        pillars: f.pillars.map((p) => ({ id: p.id, name: p.name, goal: p.goal, kpis: p.kpis.map((k) => `${k.label} いま${formatNow(k)}${k.target === "" ? "" : ` → 目標${formatKpi(num(k.target), k.unit)}`}`) })),
        listenersPath: f.listenersPath?.points ?? [],
        steps: f.steps.map((s, i) => ({ label: s.label, text: s.text, ...(stepVision(s.label) ? { vision: stepVision(s.label) } : {}), goals: goalLines(i) })),
      });
      const fill = (steps: StepDraft[] | null) => steps?.map((s, i) => (s.text.trim() || !drafts[i] ? s : { ...s, text: drafts[i].text, focus: drafts[i].focus.length ? drafts[i].focus : s.focus })) ?? null;
      setF((x) => {
        const other = x.byYears[years];
        return x.years === years ? { ...x, steps: fill(x.steps) } : other ? { ...x, byYears: { ...x.byYears, [years]: { ...other, steps: fill(other.steps) } } } : x;
      });
      toast("空欄のステップに下書きを入れました。確認して直してください");
    });

  async function save() {
    for (const k of [0, 2]) {
      const e = errorOf(k);
      if (e) {
        setError(e);
        setStep(k);
        return;
      }
    }
    if (!f.pillars || !f.steps) return;
    setSaving(true);
    try {
      const r = await client.artists.create({
        name: f.name,
        role: f.role,
        base: f.base,
        scope: f.scope,
        memo: f.memo,
        purpose: f.purpose,
        interview: f.interview,
        portfolio: f.portfolio,
        chartmetric: f.chartmetric,
        listenersPath: f.pillars.some((p) => p.kpis.some(isListenersKpi)) ? f.listenersPath : null,
        years: f.years,
        vision: f.vision,
        pillars: f.pillars.map((p) => ({ id: p.id, name: p.name, goal: p.goal, kpis: p.kpis.map((k) => ({ label: k.label, base: k.base, now: k.now, ...(k.unset ? { unset: true } : {}), target: k.target === "" ? k.now + 1 : num(k.target), unit: k.unit })) })),
        steps: f.steps.map((s, i) => {
          const vision = i < f.steps!.length - 1 ? stepVision(s.label) : "";
          const why = vision && f.ideaWhy[vision];
          return { label: s.label, text: s.text, focus: s.focus, ...(vision ? { vision, ...(why ? { visionWhy: why } : {}) } : {}), ...(i < f.steps!.length - 1 ? { goals: goalsFromInputs(s.goals) } : {}) };
        }),
        firstProject: f.first,
        reviewDate: f.reviewDate,
      });
      // 過去の推移も取り込んでおく。失敗してもプランは保存済みで、「数字」タブから取り込み直せる
      const synced = !f.chartmetric || (await client.artists.syncMetrics({ artistId: r.id }).then(
        () => true,
        () => false,
      ));
      toast(synced ? "キャリアプランを下書きとして保存しました" : "キャリアプランを保存しました。数字の推移は取り込めなかったため、「数字」タブから取り込んでください");
      router.push(`/dashboard/artists/${r.id}`);
      router.refresh();
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "保存できませんでした"}`);
    } finally {
      setSaving(false);
    }
  }

  const input = (bad?: boolean) => cn("h-9 w-full rounded-lg border bg-white px-3 text-sm outline-none focus:border-primary", bad && "border-red-300 bg-red-50/40");
  const ta = (bad?: boolean) => cn("w-full rounded-lg border bg-white px-3 py-2 text-sm leading-relaxed outline-none focus:border-primary", bad && "border-red-300 bg-red-50/40");
  const card = "rounded-xl border bg-card p-5 shadow-xs";

  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className={cn(card, "md:sticky md:top-5")}>
        <div className="mb-2 text-xs font-semibold text-muted-foreground">キャリアプランの作成</div>
        {STEPS.map((s, i) => (
          <button
            key={s}
            onClick={() => go(i)}
            className={cn("flex w-full items-center gap-2.5 rounded-lg px-1.5 py-2 text-left text-sm", i === step ? "bg-accent font-bold text-accent-foreground" : i < step ? "text-foreground" : "text-muted-foreground")}
          >
            <span className={cn("flex size-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold", i < step ? "bg-emerald-600 text-white" : i === step ? "bg-primary text-white" : "border-[1.5px]")}>
              {i < step ? "✓" : i + 1}
            </span>
            {s}
          </button>
        ))}
        {step === 0 && (
          <Button variant="outline" size="sm" className="mt-3 w-full" onClick={sample}>
            サンプルを入力
          </Button>
        )}
      </aside>

      <div>
        {error && (
          <Note tone="warn" className="mb-3 font-semibold">
            {error.msg}
          </Note>
        )}

        <Note tone="primary" className="mb-4">
          <b className="text-[13px]">このステップで決めること</b>
          <div>{STEP_WHY[step].what}</div>
          <b className="mt-2 block text-[13px]">何に使われるか</b>
          <ul className="list-disc pl-5">
            {STEP_WHY[step].use.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </Note>

        {step === 0 && (
          <>
            <section className={cn(card, "mb-4 border-indigo-200 bg-indigo-50/40")}>
              <b>インタビューから下書きを作る</b>
              <div className="mb-3 text-[12.5px] text-slate-500">
                本人へのインタビューを入れると、AIが要約して「何のために音楽をやっているか」・ヒアリングメモ・目指す姿の案・ポートフォリオの下書きを作ります。本人が挙げた数字（動員・作品数・収支など）は「現在地」の空いている欄に入ります。インタビューで語られていない項目は、AIがほかの回答から推測して埋め、どれが推測かを表示します（数字は推測しません）。あとは各ステップで確認して直すだけです（インタビューがなければ、このまま下の欄から入力できます）。
              </div>
              {f.interview ? (
                <div className="space-y-2 text-[13px]">
                  <div>
                    <span className="text-xs font-semibold text-muted-foreground">何のために音楽をやっているか</span>
                    <div className="font-semibold">{f.purpose || "（読み取れませんでした）"}</div>
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-muted-foreground">インタビューの要約（{f.interview.source}）</span>
                    <div className="whitespace-pre-wrap leading-relaxed text-slate-600">{f.interview.summary}</div>
                  </div>
                  <InferredNote items={f.interview.inferred} />
                  <Button variant="outline" size="sm" onClick={() => set({ interview: null, portfolio: null })}>
                    別のインタビューを読み込む
                  </Button>
                </div>
              ) : (
                <InterviewImport artistName={f.name} years={f.years} onRead={applyInterview} />
              )}
            </section>
            <div className={cn(card, "grid gap-3 sm:grid-cols-3")}>
              <Field label="アーティスト名" hint={f.name ? undefined : "必須"}>
                <input className={input(error?.field === "name")} value={f.name} placeholder="例：RIKU" onChange={(e) => set({ name: e.target.value })} />
              </Field>
              <Field label="活動内容">
                <input className={input()} value={f.role} placeholder="例：ラッパー／トラックメイカー" onChange={(e) => set({ role: e.target.value })} />
              </Field>
              <Field label="拠点">
                <input className={input()} value={f.base} placeholder="例：川崎" onChange={(e) => set({ base: e.target.value })} />
              </Field>
            </div>
            <section className="mt-4 rounded-xl border bg-card shadow-xs">
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                <h3 className="text-[15px] font-bold">
                  WSの業務範囲<span className="ml-2 text-xs font-normal text-muted-foreground">「業務範囲」のひな形を入れています</span>
                </h3>
                <Button variant="outline" size="sm" onClick={() => setScopeOpen(!scopeOpen)}>
                  {scopeOpen ? "閉じる" : "項目ごとに変更する"}
                </Button>
              </header>
              {!scopeOpen ? (
                <div className="grid gap-3 p-5 md:grid-cols-3">
                  {(
                    [
                      ["提供", "標準で提供", "done"],
                      ["個別協議", "個別に協議", "wait"],
                      ["担当外", "原則担当しない", "todo"],
                    ] as const
                  ).map(([v, label, tone]) => {
                    const items = Object.entries(f.scope).filter(([, x]) => x === v).map(([k]) => k);
                    return (
                      <div key={v}>
                        <Pill tone={tone}>
                          {label}（{items.length}）
                        </Pill>
                        <div className="mt-1.5 text-xs leading-relaxed text-slate-500">{items.join("／")}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div>
                  {[
                    { title: "標準で提供する業務", level: "提供" },
                    { title: "状況に応じて個別に協議する業務", level: "個別協議" },
                    { title: "原則担当しない業務", level: "担当外" },
                  ].map((g) => ({ ...g, items: scopeItems.filter((i) => i.level === g.level).map((i) => i.name) })).filter((g) => g.items.length > 0).map((g) => (
                    <div key={g.title}>
                      <div className="bg-slate-50 px-5 py-2 text-[12.5px] font-bold">{g.title}</div>
                      {g.items.map((item) => (
                        <div key={item} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2">
                          <span className="flex-1 text-[13px]">{item}</span>
                          <div className="inline-flex rounded-lg border bg-muted p-0.5">
                            {SCOPE_LEVELS.map((v) => (
                              <button
                                key={v}
                                onClick={() => set({ scope: { ...f.scope, [item]: v } })}
                                className={cn("h-7 rounded-md px-2.5 text-xs font-semibold", f.scope[item] === v ? "bg-card text-foreground shadow-sm" : "text-slate-500")}
                              >
                                {v}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              <div className="px-5 py-3 text-xs text-muted-foreground">
                契約に合わせて変更してください。ここでの設定は、タスクの担当を決めるときの注意表示に使われます。ここで変えた内容はこのアーティストだけに入ります。ひな形そのものは
                <Link href="/dashboard/scope" className="mx-0.5 text-primary underline">
                  業務範囲
                </Link>
                の画面で変えられます（管理者）。
              </div>
            </section>
          </>
        )}

        {step === 1 && (
          <>
            <div className={card}>
              <b>いまの数値</b>
              <div className="my-2.5 rounded-lg border bg-slate-50 p-3 text-[12.5px]">
                {f.chartmetric ? (
                  <div className="flex flex-wrap items-center gap-2">
                    Chartmetric：
                    <a href={`https://app.chartmetric.com/artist/${f.chartmetric.id}`} target="_blank" rel="noreferrer" className="font-medium underline">
                      {f.chartmetric.name}
                    </a>
                    <button type="button" onClick={() => set({ chartmetric: null })} className="text-muted-foreground hover:underline">
                      選び直す
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="mb-2 text-slate-500">{reading ? "数値を取っています…" : "Chartmetric で本人を選ぶと、月間リスナー・EPとアルバムの数・直近1年の曲数が入ります。目標の候補もここから出せるようになります。ライブの動員と活動収支は Chartmetric にないため、インタビューで本人が挙げた数字を入れるか、手で入れてください。"}</p>
                    <ChartmetricSearch name={f.name} auto disabled={reading} onPick={pickChartmetric} />
                  </>
                )}
              </div>
              <div className="mb-3 text-[12.5px] text-slate-500">柱の進み具合を測る出発点になります。分からないものは空欄でかまいません（「未入力」として扱います）。</div>
              <div className="grid gap-3 sm:grid-cols-3">
                {NOW_FIELDS.map(([k, label, unit, ph]) => (
                  <Field key={k} label={label}>
                    <div className="flex items-center gap-1.5">
                      <input type="number" className={input()} value={f.now[k]} placeholder={ph} onChange={(e) => set({ now: { ...f.now, [k]: e.target.value } })} />
                      <span className="whitespace-nowrap text-[12.5px] text-slate-500">{unit}</span>
                    </div>
                  </Field>
                ))}
              </div>
              <StatedNumbers f={f} />
            </div>
            <div className={cn(card, "mt-4 space-y-3")}>
              <div>
                <b>ヒアリングメモ</b>
                <div className="text-[12.5px] text-slate-500">本人の言葉で残します。目指す姿やステップの下書きをAIが作るときにも使います。</div>
              </div>
              <Field label="本人が大事にしたいこと">
                <textarea className={ta()} rows={3} value={f.memo.want} placeholder="例：自分でトラックも作るスタイルを崩さない" onChange={(e) => set({ memo: { ...f.memo, want: e.target.value } })} />
              </Field>
              <Field label="不安・課題に感じていること">
                <textarea className={ta()} rows={3} value={f.memo.worry} placeholder="例：リリースの間隔が空きがち" onChange={(e) => set({ memo: { ...f.memo, worry: e.target.value } })} />
              </Field>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className={cn(card, "space-y-4")}>
              <Field label="プランの期間">
                <div className="flex flex-wrap gap-1.5">
                  {YEARS.map((y) => (
                    <Chip key={y} on={f.years === y} onClick={() => pickYears(y)}>
                      {y}年（{Number(today().slice(0, 4)) + y}年末まで）
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="何のために音楽をやっているか（もう一つの目標）">
                <textarea
                  className={ta()}
                  rows={2}
                  value={f.purpose}
                  placeholder="例：自分の音楽で、地元の後輩に「ここからでも行ける」と見せたい"
                  onChange={(e) => set({ purpose: e.target.value, purposeInferred: false })}
                />
                {f.purposeInferred && <div className="mt-1 text-xs text-amber-700">AIがインタビュー・ヒアリングメモから推測した目的です。本人の言葉で確かめてください。</div>}
              </Field>
              <Field label={`${horizonYear}年末に目指す姿`} hint={f.vision ? undefined : "必須"}>
                <textarea
                  className={cn(ta(error?.field === "vision"), "text-base font-semibold")}
                  rows={3}
                  value={f.vision}
                  placeholder={ladder && !f.vision ? "AIが1・2・3・5年それぞれの案を考えています…" : "例：川崎発のラッパーとして、自分のトラックで勝負するスタイルが認められ、地元でワンマンが成立している"}
                  onChange={(e) => set({ vision: e.target.value })}
                />
                {f.visionIdeas?.includes(f.vision) && (
                  <div className="mt-1 text-xs text-indigo-700">
                    AIの案{f.visionIdeas.indexOf(f.vision) + 1}を入れています。本人と確かめて、下の案から選び直すか書き換えてください。
                    {f.ideaWhy[f.vision] && <span className="mt-0.5 block text-slate-600">目的とのつながり：{f.ideaWhy[f.vision]}</span>}
                  </div>
                )}
              </Field>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={() => void ladderVisions(true)} disabled={drafting !== null || ladder || !canDraft}>
                  {ladder ? "AIが考えています…" : f.laddered ? "1・2・3・5年の案を出し直す" : "AIに1・2・3・5年の案を出してもらう"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {canDraft ? "「何のために音楽をやっているか」から、5年後→3年後→2年後→1年後と逆算して作ります。目的を書き換えたら出し直してください" : "インタビューかヒアリングメモを入れると使えます"}
                </span>
              </div>
              {f.visionIdeas && (
                <div>
                  {f.visionIdeas.map((v, i) => (
                    <button key={v} onClick={() => set({ vision: v })} className={cn("mb-2 block w-full rounded-lg border-[1.5px] px-3.5 py-2.5 text-left", f.vision === v ? "border-primary bg-accent" : "hover:border-indigo-200")}>
                      <span className="text-xs text-muted-foreground">案{i + 1}</span>
                      <br />
                      <b className="text-sm">{v}</b>
                      {f.ideaWhy[v] && <span className="mt-1 block text-xs text-slate-500">目的とのつながり：{f.ideaWhy[v]}</span>}
                    </button>
                  ))}
                  <div className="text-xs text-muted-foreground">案を選んだあと、自由に書き換えられます。</div>
                </div>
              )}
            </div>
            {milestones.length > 0 && (
              <div className={cn(card, "mt-4 space-y-5")}>
                <div>
                  <b>途中の節目で目指す姿</b>
                  <div className="text-[12.5px] text-slate-500">
                    {horizonYear}年末の姿に向かう途中、それぞれの年末にどうなっていたいかです。ステップのその年に出て、AIがステップの下書きを作るときの目印にもなります。
                  </div>
                </div>
                {milestones.map((y) => {
                  const v = visionOf(y);
                  const ideas = ideasOf(y);
                  return (
                    <Field key={y} label={`${baseYear + y}年末（${y}年後）に目指す姿`}>
                      <textarea
                        className={cn(ta(), "font-semibold")}
                        rows={2}
                        value={v}
                        placeholder={ladder && !v ? "AIが案を考えています…" : "この年の終わりにどうなっていたいか"}
                        onChange={(e) => setVisionOf(y, e.target.value)}
                      />
                      {f.ideaWhy[v] && <div className="mt-1 text-xs text-slate-600">目的とのつながり：{f.ideaWhy[v]}</div>}
                      {!!ideas?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {ideas.map((idea, i) => (
                            <button
                              key={idea}
                              title={idea}
                              onClick={() => setVisionOf(y, idea)}
                              className={cn("max-w-full truncate rounded-full border px-3 py-1 text-left text-xs", v === idea ? "border-primary bg-accent font-semibold text-accent-foreground" : "text-slate-600 hover:border-indigo-200")}
                            >
                              案{i + 1}：{idea}
                            </button>
                          ))}
                        </div>
                      )}
                    </Field>
                  );
                })}
              </div>
            )}
            <div className="mt-3 text-xs text-muted-foreground">「何のために音楽をやっているか」は、食べていけるかどうかに関係なく、この音楽を通して何がしたいかです。</div>
          </>
        )}

        {step === 3 && f.pillars && (
          <>
            {f.pillars.some((p) => p.kpis.some(isListenersKpi)) && (
              <div className={cn(card, "mb-4")}>
                <b>月間リスナーの目標を、データから選ぶ</b>
                <div className="mb-3 text-[12.5px] text-slate-500">選ぶと、下の「月間リスナー」の目標と、月ごとの目標が入ります。目標はあとから直せます。</div>
                {f.chartmetric ? (
                  <GrowthPicker chartmetricId={f.chartmetric.id} listeners={num(f.now.listeners)} horizonYear={horizonYear} set={f.peerSet} onSet={(peerSet) => set({ peerSet })} path={f.listenersPath} onPick={pickPath} about={{ artistName: f.name, vision: f.vision, purpose: f.purpose, interview: f.interview?.summary ?? "", ...f.memo }} />
                ) : (
                  <Button variant="outline" onClick={() => setStep(1)}>
                    先に「現在地」で Chartmetric の本人を選ぶ
                  </Button>
                )}
                {f.listenersPath && listenersTarget > 0 && (
                  <div className="mt-4">
                    <b className="text-[13px]">月ごとの目標</b>
                    <MonthlyTargets path={f.listenersPath} target={listenersTarget} />
                  </div>
                )}
              </div>
            )}
            <p className="mb-3 text-[13px] text-slate-500">「いま」は前のステップで入れた数値です。</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {f.pillars.map((p, i) => {
                const upd = (patch: Partial<PillarDraft>) => set({ pillars: f.pillars!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                const updK = (j: number, patch: Partial<KpiDraft>) => upd({ kpis: p.kpis.map((k, m) => (m === j ? { ...k, ...patch } : k)) });
                return (
                  <div key={p.id} className={card}>
                    <div className="flex gap-2">
                      <input className={cn(input(), "w-32 font-bold")} value={p.name} onChange={(e) => upd({ name: e.target.value })} />
                      <input className={input()} value={p.goal} onChange={(e) => upd({ goal: e.target.value })} />
                    </div>
                    {p.kpis.map((k, j) => (
                      <div key={j} className="mt-2.5 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center gap-1.5">
                          <input className={input()} value={k.label} onChange={(e) => updK(j, { label: e.target.value })} />
                          <Button variant="ghost" size="sm" title="この指標を削除" onClick={() => upd({ kpis: p.kpis.filter((_, m) => m !== j) })}>
                            ×
                          </Button>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
                          いま <b className="text-foreground">{formatNow(k)}</b> → {horizonYear}年末の目標
                          <input type="number" className={cn(input(), "w-28 text-right")} value={k.target} placeholder="—" onChange={(e) => updK(j, { target: e.target.value })} />
                          {k.unit}
                        </div>
                        {k.note && <div className="mt-1.5 text-xs text-indigo-700">{k.note}</div>}
                      </div>
                    ))}
                    <Button variant="ghost" size="sm" className="mt-1.5 text-primary" onClick={() => upd({ kpis: [...p.kpis, { label: "新しい指標", base: 0, now: 0, target: "", unit: "" }] })}>
                      ＋ 指標を追加
                    </Button>
                  </div>
                );
              })}
            </div>
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
              <Button variant="outline" onClick={aiTargets}>
                ほかの目標の案を入れる
              </Button>
              <span className="text-xs text-muted-foreground">月間リスナーの案を選ぶと自動で入ります。空欄と、自動で入れたまま直していない欄だけを埋めます。動員は、月間リスナーの目標と社内の実績の割合から計算します</span>
            </div>
          </>
        )}

        {step === 4 && f.steps && f.pillars && (
          <>
            <div className="grid items-start gap-3.5 md:grid-cols-3">
              {f.steps.map((s, i) => {
                const upd = (patch: Partial<StepDraft>) => set({ steps: f.steps!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                const last = i === f.steps!.length - 1;
                return (
                  <div key={i} className={cn("rounded-xl p-3", i === 0 ? "bg-indigo-50" : "bg-slate-100")}>
                    <input className={cn(input(), "mb-2 w-36 font-bold")} value={s.label} onChange={(e) => upd({ label: e.target.value })} />
                    {(last ? f.vision : stepVision(s.label)) && (
                      <div className="mb-2 rounded-lg bg-white/70 px-3 py-2 text-[12.5px] leading-relaxed">
                        <span className="text-[11px] font-semibold text-muted-foreground">{last ? "期限に目指す姿" : "この年の終わりに目指す姿"}</span>
                        <br />
                        <b>{last ? f.vision : stepVision(s.label)}</b>
                      </div>
                    )}
                    <textarea className={ta()} rows={8} value={s.text} placeholder="この時期にやること" onChange={(e) => upd({ text: e.target.value })} />
                    <div className="mb-1.5 mt-2.5 text-xs font-semibold text-muted-foreground">重点を置く柱</div>
                    <div className="flex flex-wrap gap-1.5">
                      {f.pillars!.map((p) => (
                        <Chip key={p.id} on={s.focus.includes(p.id)} onClick={() => upd({ focus: s.focus.includes(p.id) ? s.focus.filter((x) => x !== p.id) : [...s.focus, p.id] })}>
                          {p.name}
                        </Chip>
                      ))}
                    </div>
                    <div className="mb-1 mt-3 text-xs font-semibold text-muted-foreground">{last ? "期限の目標（「柱と指標」で決めた値）" : `${s.label}の終わりの目標`}</div>
                    <div className="space-y-1">
                      {goalKpis().map(({ pillar, k, key }) => (
                        <div key={key} className={cn("flex items-center gap-1.5 text-[12px]", !s.focus.includes(pillar) && "text-slate-400")}>
                          <span className="min-w-0 flex-1 truncate" title={k.label}>
                            {k.label}
                          </span>
                          {last ? (
                            <b className="tabular-nums text-foreground">{k.target === "" ? "未設定" : fmt(num(k.target))}</b>
                          ) : (
                            <input
                              type="number"
                              className="h-7 w-24 rounded-md border bg-white px-2 text-right text-[12px] text-foreground outline-none focus:border-primary"
                              value={s.goals[key] ?? ""}
                              placeholder="—"
                              onChange={(e) => upd({ goals: { ...s.goals, [key]: e.target.value } })}
                            />
                          )}
                          <span className="w-7 text-slate-500">{k.unit}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
              <Button onClick={aiSteps} disabled={drafting !== null || f.steps.every((s) => s.text.trim())}>
                {drafting === "steps" ? "AIが考えています…" : "AIにステップの下書きを出してもらう"}
              </Button>
              <span className="text-xs text-muted-foreground">目指す姿・柱の目標・時期ごとの目標・インタビューから作ります（空欄の時期だけ、やることと重点の柱を入れます）</span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              <Button variant="outline" onClick={() => set({ steps: fillStepGoals(f, horizonYear, true) })}>
                時期ごとの目標を案に戻す
              </Button>
              <span className="text-xs text-muted-foreground">
                時期ごとの目標は、いまの値から期限の目標までを時期の長さで割り振った案です（月間リスナーは、選んだ案の伸び方に合わせます）。いまが未入力の指標には入りません。直した値は、柱の目標を変えても残ります
              </span>
            </div>
          </>
        )}

        {step === 5 && f.steps && f.pillars && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="grid content-start gap-4">
              <div className={cn(card, "space-y-3")}>
                <Chip on={f.first.make} onClick={() => set({ first: { ...f.first, make: !f.first.make } })}>
                  {f.first.make ? "✓ " : ""}最初のステップの企画を、いま作る
                </Chip>
                {f.first.make ? (
                  <>
                    <Field label={`企画名（${f.steps[0].label}のステップ）`}>
                      <input className={input()} value={f.first.title} onChange={(e) => set({ first: { ...f.first, title: e.target.value } })} />
                    </Field>
                    <Field label="含めるもの">
                      <div className="flex flex-wrap gap-1.5">
                        {["EP", "アルバム", "シングル", "ワンマン", "企画ライブ"].map((t) => (
                          <Chip key={t} on={f.first.types.includes(t)} onClick={() => set({ first: { ...f.first, types: f.first.types.includes(t) ? f.first.types.filter((x) => x !== t) : [...f.first.types, t] } })}>
                            {t}
                          </Chip>
                        ))}
                      </div>
                    </Field>
                    <div className="text-xs text-muted-foreground">企画は「構想」の下書きで作られます。日程・担当・予算は、企画画面からAIかテンプレートで作ります。</div>
                  </>
                ) : (
                  <div className="text-[12.5px] text-slate-500">企画はあとからロードマップの「＋ このステップに企画を追加」で作れます。</div>
                )}
              </div>
              <div className={card}>
                <Field label="本人と合意する打ち合わせ（最初のキャリアレビュー）">
                  <input type="date" className={cn(input(), "max-w-56")} value={f.reviewDate} onChange={(e) => set({ reviewDate: e.target.value })} />
                </Field>
                <div className="mt-2 text-[12.5px] text-slate-500">保存すると「判断待ち」に「キャリアプランの合意」が追加されます。打ち合わせで本人とWSの確認がそろうと、プランが確定します。</div>
              </div>
            </div>
            <div className={cn(card, "self-start")}>
              <b>プランの内容</b>
              <div className="mt-2.5">
                <b>{f.name}</b>
                <div className="text-[11.5px] text-muted-foreground">{[f.role, f.base].filter(Boolean).join(" ・ ")}</div>
              </div>
              <Note tone="primary" className="my-3">
                {f.purpose && (
                  <>
                    <b className="text-xs">何のために音楽をやっているか</b>
                    <br />
                    {f.purpose}
                    <br />
                  </>
                )}
                <b className="text-xs">{horizonYear}年末に目指す姿</b>
                <br />
                {f.vision}
              </Note>
              {f.pillars.map((p) => (
                <div key={p.id} className="border-b border-slate-100 py-1.5 text-[12.5px]">
                  <b>{p.name}</b>
                  {p.kpis.map((k, j) => (
                    <span key={j}>
                      {j > 0 && "／"}
                      {k.label} {formatNow(k)} → {k.target === "" ? <span className="text-red-600">未設定</span> : formatKpi(num(k.target), k.unit)}
                    </span>
                  ))}
                </div>
              ))}
              <div className="mt-2.5 text-xs font-semibold text-muted-foreground">ステップ</div>
              {f.steps.map((s, i) => (
                <div key={s.label} className="py-0.5 text-[12.5px]">
                  <b>{s.label}</b>　{s.text || <span className="text-red-600">未入力</span>}
                  {goalLines(i).length > 0 && <div className="text-[11.5px] text-slate-500">終わりの目標：{goalLines(i).join("／")}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 flex justify-between">
          <Button variant="outline" onClick={() => go(step - 1)} disabled={step === 0}>
            戻る
          </Button>
          {step < 5 ? (
            <Button onClick={() => go(step + 1)}>次へ：{STEPS[step + 1]}</Button>
          ) : (
            <Button onClick={save} disabled={saving}>
              下書きとして保存
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
