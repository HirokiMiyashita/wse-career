"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { currentStep, formatKpi, formatNow, today } from "@/lib/domain/calc";
import type { ListenersPath } from "@/lib/domain/growth";
import { blankNext, countReached, horizonOf, MAX_YEARS, stepLabels, verdictText } from "@/lib/domain/plan-period";
import type { Artist, Kpi, PillarKey, PlanReview } from "@/lib/domain/types";
import { stepGoalLines } from "@/lib/domain/step-goals";
import { Note, Panel } from "@/components/app/ui";
import { useToast } from "@/components/app/overlay";
import { useAction } from "@/components/app/use-action";
import { KpiButton } from "@/components/artist/plan-editor";
import { finishKpi, input, PlanFields, type PillarEdit, type StepEdit } from "@/components/artist/plan-fields";
import { PlanResults } from "@/components/artist/plan-results";
import { Chip } from "@/components/project/new-project-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const REVIEW_FIELDS = [
  ["good", "できたこと", "例：1stアルバムを出し、代表曲ができた"],
  ["issues", "課題", "例：東京での動員が思ったほど伸びなかった"],
  ["next", "次に活かすこと", "例：告知は10週前から始める"],
] as const;

/** 次の期間のプランを作る。いまのプランの振り返り → 期間と目指す姿 → 柱・ステップ → 企画の引き継ぎ → 合意に出す */
export function NextPlanEditor({ artist, active, lessons }: {
  artist: Artist;
  /** 進行中の企画。last は最後の予定の日 */
  active: { id: string; title: string; last: string | null }[];
  /** いまのプランの企画の振り返り */
  lessons: PlanReview;
}) {
  const router = useRouter();
  const toast = useToast();
  const { run, pending } = useAction();
  const pl = artist.plan;
  const now = today();
  const [init] = useState(() => pl.next ?? blankNext(artist, now, Math.min(pl.years, MAX_YEARS)));
  const currentKpi = (pillar: PillarKey, k: Pick<Kpi, "label" | "unit">) => pl.pillars.find((p) => p.id === pillar)?.kpis.find((x) => x.label === k.label && x.unit === k.unit);
  /** いまのプランと同じ指標の「いま」は、いつも最新の値にする */
  const fresh = (pillar: PillarKey, k: PillarEdit["kpis"][number]): PillarEdit["kpis"][number] => {
    const c = currentKpi(pillar, k);
    return c ? { label: k.label, unit: k.unit, target: k.target, base: c.now, now: c.now, ...(c.unset ? { unset: true } : {}) } : k;
  };

  const [review, setReview] = useState(() => ({ good: init.review.good.join("\n"), issues: init.review.issues.join("\n"), next: init.review.next.join("\n") }));
  const [years, setYears] = useState(init.years);
  const [vision, setVision] = useState(init.vision);
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [edited, setPillars] = useState<PillarEdit[]>(init.pillars);
  const pillars = edited.map((p) => ({ ...p, kpis: p.kpis.map((k) => fresh(p.id, k)) }));
  const [steps, setSteps] = useState<StepEdit[]>(() => init.steps.map((s) => ({ ...s, from: null })));
  /** 期間を縮めて外れたステップ（戻したときに書いた内容を失わないため） */
  const [stash, setStash] = useState<Record<string, StepEdit>>({});
  const [path, setPath] = useState<ListenersPath | null>(pl.next?.listenersPath ?? null);
  const [carry, setCarry] = useState<Record<string, number>>(init.carry);
  const [ideaSteps, setIdeaSteps] = useState<Record<string, number | null>>(init.ideas);
  const [drafting, setDrafting] = useState<"vision" | "steps" | null>(null);

  const year = init.startYear + years - 1;
  const kpis = pl.pillars.flatMap((p) => p.kpis);
  const at = (step: number) => Math.min(step, steps.length - 1);
  const carryOf = (p: (typeof active)[number]) => at(carry[p.id] ?? currentStep(steps, p.last ?? now));
  const hasLessons = [...lessons.good, ...lessons.issues, ...lessons.next].some((x) => x.trim());

  function pickYears(y: number) {
    const known = { ...stash, ...Object.fromEntries(steps.map((s) => [s.label, s])) };
    setStash(known);
    setSteps(stepLabels(init.startYear, y).map((label) => known[label] ?? { label, text: "", focus: [], from: null }));
    setYears(y);
  }
  function copyLessons() {
    const add = (text: string, xs: string[]) => [...new Set([...lines(text), ...xs.map((x) => x.trim()).filter(Boolean)])].join("\n");
    setReview((r) => ({ good: add(r.good, lessons.good), issues: add(r.issues, lessons.issues), next: add(r.next, lessons.next) }));
  }

  const about = () => ({
    artistName: artist.name,
    role: artist.role,
    base: "",
    horizon: horizonOf(year),
    purpose: pl.purpose ?? "",
    interview: [
      pl.interview?.summary ?? "",
      `【${pl.horizon}までの前のプラン】目指す姿「${pl.vision}」。結果：${kpis.map(verdictText).join("、")}`,
      ...REVIEW_FIELDS.flatMap(([k, label]) => (lines(review[k]).length ? [`前のプランの${label}：${lines(review[k]).join("／")}`] : [])),
    ]
      .filter(Boolean)
      .join("\n"),
    want: pl.memo?.want ?? "",
    worry: pl.memo?.worry ?? "",
    numbers: kpis.filter((k) => !k.unset).map((k) => `${k.label} ${formatNow(k)}`),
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
  const aiVision = () => draft("vision", async () => setIdeas(await client.artists.draftVisions(about())));
  const aiSteps = () =>
    draft("steps", async () => {
      const asked = steps;
      const r = await client.artists.draftSteps({
        ...about(),
        vision,
        pillars: pillars.map((p) => ({ id: p.id, name: p.name, goal: p.goal, kpis: p.kpis.map((k) => `${k.label} いま${formatNow(k)} → 目標${formatKpi(k.target, k.unit)}`) })),
        listenersPath: path?.points ?? [],
        steps: asked.map((s, i) => ({ label: s.label, text: s.text, goals: stepGoalLines(asked, pillars, i) })),
      });
      // 待っている間に変わっていても、同じ名前で空のステップにだけ入れる
      setSteps((xs) =>
        xs.map((s) => {
          const d = r[asked.findIndex((x) => x.label === s.label)];
          return s.text.trim() || !d ? s : { ...s, text: d.text, focus: d.focus.length ? d.focus : s.focus };
        }),
      );
      toast("空欄のステップに下書きを入れました。確認して直してください");
    });

  const save = (submit: boolean) =>
    run(
      () =>
        client.artists.saveNextPlan({
          artistId: artist.id,
          pastCount: pl.past?.length ?? 0,
          startYear: init.startYear,
          years,
          vision,
          pillars: pillars.map((p) => ({ ...p, kpis: p.kpis.map(finishKpi) })),
          steps: steps.map(({ label, text, focus, goals }) => ({ label, text, focus, goals })),
          listenersPath: path,
          review: { good: lines(review.good), issues: lines(review.issues), next: lines(review.next) },
          carry: Object.fromEntries(active.map((p) => [p.id, carryOf(p)])),
          ideas: Object.fromEntries(pl.ideas.map((x) => [x.id, ideaSteps[x.id] === undefined ? 0 : ideaSteps[x.id]])),
          submit,
        }),
      submit ? "合意に出しました。本人とWSの承認がそろうと切り替わります" : "途中の内容を保存しました",
    ).then((r) => r && submit && router.push(`/dashboard/artists/${artist.id}`));

  const missing = [
    !Object.values(review).some((x) => x.trim()) && "いまのプランの振り返り",
    !vision.trim() && "目指す姿",
    steps.some((s) => !s.text.trim()) && "ステップの「この時期にやること」",
  ].filter(Boolean);
  const card = "rounded-xl border bg-card p-5 shadow-xs";
  const stepSelect = "h-8 max-w-full rounded-md border bg-white px-2 text-[12.5px]";

  return (
    <div className="space-y-4">
      {pl.next?.status === "合意待ち" && <Note tone="warn">このプランは合意待ちです。直して保存すると、それまでの承認は取り消され、もう一度合意が必要になります。</Note>}

      <Panel title={`1. ${pl.horizon}までのプランを振り返る`} hint={`指標${kpis.length}のうち${countReached(kpis)}を達成`} action={<KpiButton artist={artist} />}>
        <div className="px-5 pb-5 pt-2">
          <PlanResults pillars={pl.pillars} />
          <p className="mt-1 text-[12px] text-slate-500">判定は、いまの値と目標から自動で出しています。値が古いときは「現在地を更新」で直してください。切り替わった時点の値が履歴に残ります。</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <b className="text-[13px]">期間全体の振り返り</b>
            {hasLessons && (
              <Button type="button" size="sm" variant="outline" onClick={copyLessons}>
                企画の振り返りから写す
              </Button>
            )}
          </div>
          <div className="mt-2 grid gap-3 md:grid-cols-3">
            {REVIEW_FIELDS.map(([k, label, ph]) => (
              <label key={k} className="text-xs font-semibold text-slate-600">
                {label}（1行に1つ）
                <textarea rows={4} className={cn(input, "mt-1 h-auto py-2 font-normal leading-relaxed")} value={review[k]} placeholder={ph} onChange={(e) => setReview({ ...review, [k]: e.target.value })} />
              </label>
            ))}
          </div>
        </div>
      </Panel>

      <section className={card}>
        <b>2. 次の期間と、目指す姿</b>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {Array.from({ length: MAX_YEARS }, (_, i) => i + 1).map((y) => (
            <Chip key={y} on={years === y} onClick={() => pickYears(y)}>
              {y}年
            </Chip>
          ))}
          <span className="text-[12.5px] text-slate-500">
            {init.startYear}年から{year}年末まで
          </span>
        </div>
        <label className="mt-4 block text-xs font-semibold text-slate-600">
          {year}年末に目指す姿（いまのプランの内容を入れてあります）
          <textarea rows={2} className={cn(input, "mt-1 h-auto py-2 leading-relaxed")} value={vision} onChange={(e) => setVision(e.target.value)} />
        </label>
        <Button type="button" size="sm" variant="outline" className="mt-2" disabled={drafting !== null} onClick={aiVision}>
          {drafting === "vision" ? "AIが考えています…" : `振り返りをもとにAIに案を出してもらう`}
        </Button>
        {ideas && (
          <div className="mt-2 space-y-1.5">
            {ideas.map((x) => (
              <button key={x} type="button" onClick={() => setVision(x)} className={cn("block w-full rounded-lg border px-3 py-2 text-left text-[13px] leading-relaxed", vision === x ? "border-primary bg-accent" : "hover:border-indigo-300")}>
                {x}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="px-1 text-[13px] text-slate-600">
        <b className="text-[15px] text-foreground">3. 柱とステップ</b>
        <span className="ml-2">「いま」が新しい出発点になり、進み具合は0%から数え直します。</span>
      </div>
      <PlanFields
        pillars={pillars}
        setPillars={setPillars}
        steps={steps}
        setSteps={setSteps}
        path={path}
        setPath={setPath}
        chartmetricId={pl.chartmetric?.id}
        horizonYear={year}
        about={{ artistName: artist.name, vision, purpose: pl.purpose ?? "", interview: about().interview, want: pl.memo?.want ?? "", worry: pl.memo?.worry ?? "" }}
        lockedNow={(pillar, k) => currentKpi(pillar, k) !== undefined}
        targetHint={(k) => (!k.unset && k.target <= k.now && k.label ? (k.target === k.now ? "いまと同じ値です。いまの水準を保つ目標として扱います" : "もう届いている目標です。新しい目標を入れてください（いまの水準を保つなら、いまと同じ値に）") : null)}
        stepsAction={
          <Button type="button" size="sm" variant="outline" disabled={drafting !== null || !vision.trim() || steps.every((s) => s.text.trim())} onClick={aiSteps}>
            {drafting === "steps" ? "AIが考えています…" : "空欄をAIに下書きしてもらう"}
          </Button>
        }
      />

      <section className={card}>
        <b>4. 続ける企画を、次のプランに置く</b>
        {active.length + pl.ideas.length === 0 ? (
          <div className="mt-2 text-[13px] text-slate-500">進行中・構想中の企画はありません。</div>
        ) : (
          <div className="mt-2">
            {active.map((p) => (
              <label key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-[13px] last:border-0">
                <span className="min-w-40 flex-1">
                  <b>{p.title}</b>
                  <span className="ml-2 text-[11.5px] text-slate-500">進行中</span>
                </span>
                <select className={stepSelect} value={carryOf(p)} onChange={(e) => setCarry({ ...carry, [p.id]: Number(e.target.value) })}>
                  {steps.map((s, i) => (
                    <option key={i} value={i}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {pl.ideas.map((x) => (
              <label key={x.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-[13px] last:border-0">
                <span className="min-w-40 flex-1">
                  <b>{x.title}</b>
                  <span className="ml-2 text-[11.5px] text-slate-500">構想中</span>
                </span>
                <select className={stepSelect} value={ideaSteps[x.id] === null ? "none" : at(ideaSteps[x.id] ?? 0)} onChange={(e) => setIdeaSteps({ ...ideaSteps, [x.id]: e.target.value === "none" ? null : Number(e.target.value) })}>
                  {steps.map((s, i) => (
                    <option key={i} value={i}>
                      {s.label}
                    </option>
                  ))}
                  <option value="none">引き継がない</option>
                </select>
              </label>
            ))}
          </div>
        )}
        <p className="mt-2 text-[12px] text-slate-500">終わった企画は、いまのプランと一緒に履歴に残ります。</p>
      </section>

      <section className={cn(card, "flex flex-wrap items-center gap-2")}>
        <div className="min-w-60 flex-1 text-[12.5px] text-slate-600">{missing.length ? `合意に出すには、${missing.join("・")}を入れてください。` : "合意がそろうまで、いまのプランのまま進みます。"}</div>
        {pl.next && (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("次のプランの下書きを消します。いまのプランは変わりません。よろしいですか？")) return;
              run(() => client.artists.discardNextPlan({ artistId: artist.id }), "次のプランの下書きを消しました").then((r) => r && router.push(`/dashboard/artists/${artist.id}`));
            }}
          >
            下書きを消す
          </Button>
        )}
        <Button variant="outline" disabled={pending || !vision.trim()} onClick={() => save(false)}>
          途中で保存する
        </Button>
        <Button disabled={pending || missing.length > 0} onClick={() => save(true)}>
          {pl.next?.status === "合意待ち" ? "直して合意を取り直す" : "本人とWSの合意に出す"}
        </Button>
      </section>
    </div>
  );
}
