"use client";

import { useState } from "react";
import { client } from "@/lib/orpc/client";
import { fmt, today } from "@/lib/domain/calc";
import { MIN_PEERS, propose, SCENARIOS, type ListenersPath, type Peer, type PeerGrowth, type Proposal } from "@/lib/domain/growth";
import { Note } from "@/components/app/ui";
import { useToast } from "@/components/app/overlay";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 読み込んだ比較相手と、人が外した相手。取り直すと費用がかかるため、呼び出し側で持っておく */
export interface PeerSet {
  chartmetricId: number;
  peers: Peer[];
  excluded: number[];
}

/** AI が案をすすめるときに読む、本人についての情報 */
export interface AboutArtist {
  artistName: string;
  vision: string;
  purpose: string;
  interview: string;
  want: string;
  worry: string;
}
type Advice = Awaited<ReturnType<typeof client.artists.adviseGrowth>>;

const monthLabel = (m: string) => `${Number(m.slice(0, 4))}年${Number(m.slice(5))}月`;
const STATUS: Record<PeerGrowth["status"], (p: PeerGrowth) => string> = {
  compared: (p) => `${monthLabel(p.reached!)}に同じ規模`,
  recent: (p) => `${monthLabel(p.reached!)}に同じ規模（まだ1年たっていない）`,
  above: () => "記録の最初から上回っていた",
  below: () => "まだ同じ規模に届いていない",
};

/** 月間リスナーの目標を、似たアーティストの実際の伸び方から3案出して選ぶ */
export function GrowthPicker({ chartmetricId, listeners, horizonYear, set, onSet, path, onPick, about }: {
  chartmetricId: number;
  listeners: number;
  horizonYear: number;
  set: PeerSet | null;
  onSet: (s: PeerSet) => void;
  path: ListenersPath | null;
  onPick: (p: ListenersPath) => void;
  about: AboutArtist;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<{ key: string; advice: Advice } | null>(null);
  const loaded = set?.chartmetricId === chartmetricId ? set : null;

  async function load() {
    setLoading(true);
    try {
      onSet({ chartmetricId, peers: await client.artists.growthPeers({ chartmetricId }), excluded: [] });
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "取得できませんでした"}`);
    } finally {
      setLoading(false);
    }
  }

  if (!loaded)
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" variant="outline" disabled={loading || listeners <= 0} onClick={load}>
          {loading ? "比べています…" : "似たアーティストから目標の候補を出す"}
        </Button>
        <span className="text-xs text-muted-foreground">{listeners > 0 ? "Chartmetric の似たアーティスト（最大15人）の過去の伸び方から計算します。1回およそ$0.16" : "先に、いまの月間リスナーを入れてください"}</span>
      </div>
    );

  const from = today();
  const included = loaded.peers.filter((p) => !loaded.excluded.includes(p.id));
  const r = propose(included, listeners, from, horizonYear);
  const rows = propose(loaded.peers, listeners, from, horizonYear).peers;
  const years = r.counts.slice(0, Math.min(3, r.counts.length));
  const toggle = (id: number) => onSet({ ...loaded, excluded: loaded.excluded.includes(id) ? loaded.excluded.filter((x) => x !== id) : [...loaded.excluded, id] });
  const pick = (p: Proposal) =>
    onPick({
      scenario: p.scenario,
      base: { date: from, value: listeners },
      points: p.points,
      basis: { peers: r.peers.filter((x) => x.status === "compared").map((x) => x.name), counts: r.counts, computedAt: from },
    });
  const question = { ...about, listeners, proposals: r.proposals };
  const key = JSON.stringify(question);
  // 案や本人の情報が変わったら、前のおすすめは出さない
  const advice = answer?.key === key ? answer.advice : null;
  const canAsk = [about.purpose, about.interview, about.want, about.worry].some((x) => x.trim());
  async function ask() {
    setAsking(true);
    try {
      setAnswer({ key, advice: await client.artists.adviseGrowth(question) });
    } catch (e) {
      toast(`エラー：${e instanceof Error ? e.message : "聞けませんでした"}`);
    } finally {
      setAsking(false);
    }
  }
  const guessedFrom = Number(from.slice(0, 4)) + r.reliableYears;

  return (
    <div>
      {r.proposals.length === 0 ? (
        <Note tone="warn">
          いまの本人（{fmt(listeners)}人）と同じ規模を通って1年以上たった人が{r.counts[0] ?? 0}人しかいないため、候補を出せません（{MIN_PEERS}人以上必要）。目標は手で入れてください。
        </Note>
      ) : (
        <>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {r.proposals.map((p) => {
              const s = SCENARIOS.find((x) => x.key === p.scenario)!;
              const on = path?.scenario === p.scenario && path.base.value === listeners && path.points.length === p.points.length && path.points.every((x, i) => x.value === p.points[i].value);
              return (
                <button
                  key={p.scenario}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(p)}
                  className={cn("flex flex-col justify-start rounded-lg border bg-white p-3 text-left transition *:w-full", on ? "border-primary ring-[3px] ring-accent" : "hover:border-indigo-300")}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <b className="text-[14px]">{s.label}</b>
                    {on && <span className="text-[11.5px] font-semibold text-primary">✓ 選択中</span>}
                  </div>
                  <div className="text-[11.5px] text-slate-500">{s.hint}</div>
                  {advice?.scenario === p.scenario && <div className="mt-1 text-[11.5px] font-semibold text-accent-foreground">AIのおすすめ</div>}
                  <dl className="mt-2 space-y-0.5 text-[12.5px]">
                    {p.points.map((x) => (
                      <div key={x.date} className="flex justify-between gap-2">
                        <dt className="whitespace-nowrap text-slate-500">
                          {Number(x.date.slice(0, 4))}年末{Number(x.date.slice(0, 4)) > guessedFrom && "*"}
                        </dt>
                        <dd className="font-semibold tabular-nums">
                          {fmt(x.value)}人<span className="ml-1 font-normal text-slate-500">×{(x.value / listeners).toFixed(2)}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-500">
            似た人が、いまの本人と同じ{fmt(listeners)}人に届いたあとの伸び方です（比べた人数：{years.map((n, i) => `${i + 1}年後${n}人`).join("・")}）。
            {r.reliableYears < r.counts.length && horizonYear > guessedFrom && `* ${guessedFrom + 1}年以降は比べられる人が${MIN_PEERS}人に満たないため、伸びを前の年の半分に抑えた推定です。`}
            人数が少ないので目安として使ってください。
          </p>
          {(() => {
            const used = r.peers.filter((x) => x.status === "compared");
            return (
              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <div className="text-[12px] font-semibold text-slate-600">参考にしたアーティスト（{used.length}人）</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {used.map((x) => (
                    <span key={x.id} className="inline-flex items-baseline gap-1 rounded-md border bg-white px-2 py-0.5 text-[12px]" title={`${STATUS[x.status](x)}。いまの月間リスナー ${x.latest === null ? "—" : `${fmt(x.latest)}人`}`}>
                      <b className="font-semibold">{x.name}</b>
                      <span className="tabular-nums text-slate-500">{x.ratios[0] != null ? `1年後×${x.ratios[0].toFixed(2)}` : "1年未満"}</span>
                    </span>
                  ))}
                </div>
                <div className="mt-1.5 text-[11.5px] text-slate-500">いまの本人と同じ月間リスナーを通ったことがある人だけを使っています。外したい人は下の「比べた相手を見る・外す」から外せます。</div>
              </div>
            );
          })()}
          {advice ? (
            <Note tone="primary" className="mt-3">
              <b>AIのおすすめ：{SCENARIOS.find((s) => s.key === advice.scenario)?.label}</b>
              <p className="mt-1">{advice.reason}</p>
              <p className="mt-1">{advice.whyNot}</p>
              <div className="mt-2 font-semibold">確かめておくこと</div>
              <ul className="list-disc pl-5">
                {advice.conditions.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              {(() => {
                const rec = r.proposals.find((p) => p.scenario === advice.scenario);
                const label = SCENARIOS.find((s) => s.key === advice.scenario)?.label;
                const chosen = path?.scenario === advice.scenario && path.base.value === listeners;
                return (
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    {rec && (
                      <Button type="button" size="sm" disabled={chosen} onClick={() => pick(rec)}>
                        {chosen ? `✓「${label}」を選んでいます` : `おすすめの「${label}」を選ぶ`}
                      </Button>
                    )}
                    <span className="text-xs">案を決めるのはマネージャーと本人です。ほかの案にするときは、上のカードから選んでください。</span>
                  </div>
                );
              })()}
            </Note>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <Button type="button" variant="outline" size="sm" disabled={asking || !canAsk} onClick={ask}>
                {asking ? "考えています…" : "本人に合う案をAIに聞く"}
              </Button>
              <span className="text-xs text-muted-foreground">{canAsk ? "インタビューやヒアリングメモと照らして、1つすすめます（数字は変えません）" : "インタビューかヒアリングメモを入れると使えます"}</span>
            </div>
          )}
        </>
      )}
      <details className="mt-2 text-[12.5px]">
        <summary className="cursor-pointer font-semibold text-primary">比べた相手を見る・外す（{included.length}／{loaded.peers.length}人）</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead className="text-left text-[11.5px] text-slate-500">
              <tr className="border-b">
                <th className="py-1.5 font-medium">比べる</th>
                <th className="py-1.5 text-right font-medium">いまの月間リスナー</th>
                <th className="py-1.5 pl-4 font-medium">本人と同じ規模だった時期</th>
                {years.map((_, i) => (
                  <th key={i} className="py-1.5 pl-3 text-right font-medium">
                    {i + 1}年後
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const off = loaded.excluded.includes(p.id);
                return (
                  <tr key={p.id} className={cn("border-b last:border-0", off && "text-slate-400")}>
                    <td className="py-1.5">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={!off} onChange={() => toggle(p.id)} />
                        {p.name}
                      </label>
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{p.latest === null ? "—" : `${fmt(p.latest)}人`}</td>
                    <td className="py-1.5 pl-4">{STATUS[p.status](p)}</td>
                    {years.map((_, i) => (
                      <td key={i} className="py-1.5 pl-3 text-right tabular-nums">
                        {p.ratios[i] == null ? "—" : `×${p.ratios[i].toFixed(2)}`}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-1.5 text-[11.5px] text-slate-500">まだ届いていない人は計算に入りません。そのぶん、候補は伸びた人に寄って高めに出ることがあります。</p>
      </details>
    </div>
  );
}
