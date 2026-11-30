"use client";

import { client } from "@/lib/orpc/client";
import { RIGHTS_LABELS, SONG_STAGES } from "@/lib/domain/constants";
import type { RightsState, Song } from "@/lib/domain/types";
import { Bar } from "@/components/app/ui";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";

const input = "h-8 rounded-md border bg-white px-2 text-[12.5px] outline-none focus:border-primary";
const NEXT: Record<RightsState, RightsState> = { ng: "ok", ok: "na", na: "ng" };
const RIGHT_VIEW: Record<RightsState, [string, string]> = {
  ok: ["確認済", "bg-emerald-50 text-emerald-700 border-emerald-200"],
  ng: ["要確認", "bg-amber-50 text-amber-700 border-amber-200"],
  na: ["対象外", "bg-white text-muted-foreground"],
};

/** 収録候補の楽曲：制作段階と権利（独占利用・著作権・原盤・印税分配）を曲ごとに管理する */
export function SongsTable({ artistId, songs, projects, projectId }: { artistId: string; songs: Song[]; projects?: { id: string; title: string }[]; projectId?: string }) {
  const { run, pending } = useAction();
  const save = (s: Song, patch: Partial<Song>, msg = "保存しました") =>
    run(() => client.library.saveSong({ artistId, song: { ...s, ...patch, projectId: patch.projectId !== undefined ? patch.projectId : (s.projectId ?? null) } }), msg);
  const add = () =>
    run(
      () => client.library.saveSong({ artistId, song: { no: `M${songs.length + 1}`, title: "新しい曲", beat: "", stage: 0, rights: ["ng", "ng", "ng", "ng"], memo: "", projectId: projectId ?? null } }),
      "収録候補に追加しました",
    );
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[980px] text-[13px]">
        <thead>
          <tr className="bg-slate-50 text-left text-xs text-muted-foreground">
            {["No.", "曲名", "ビート", "制作段階", ...RIGHTS_LABELS, ...(projects ? ["企画"] : []), "メモ", ""].map((h) => (
              <th key={h} className="whitespace-nowrap border-b px-2.5 py-2.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {songs.map((s) => (
            <tr key={s.id} className="border-b border-slate-100">
              <td className="px-2.5 py-1.5">
                <input key={s.no} className={cn(input, "w-14")} defaultValue={s.no} onBlur={(e) => e.target.value !== s.no && save(s, { no: e.target.value })} />
              </td>
              <td className="px-2.5 py-1.5">
                <input key={s.title} className={cn(input, "w-40 font-semibold")} defaultValue={s.title} onBlur={(e) => e.target.value && e.target.value !== s.title && save(s, { title: e.target.value })} />
              </td>
              <td className="px-2.5 py-1.5">
                <input key={s.beat} className={cn(input, "w-32")} defaultValue={s.beat} placeholder="例：買い切り" onBlur={(e) => e.target.value !== s.beat && save(s, { beat: e.target.value })} />
              </td>
              <td className="min-w-36 px-2.5 py-1.5">
                <select className={cn(input, "w-full")} value={s.stage} onChange={(e) => save(s, { stage: Number(e.target.value) })}>
                  {SONG_STAGES.map((x, i) => (
                    <option key={x} value={i}>
                      {x}
                    </option>
                  ))}
                </select>
                <Bar value={(s.stage / 5) * 100} tone={s.stage === 5 ? "ok" : "primary"} className="mt-1" />
              </td>
              {s.rights.map((r, i) => (
                <td key={i} className="px-2.5 py-1.5">
                  <button
                    disabled={pending}
                    title="クリックで 要確認 → 確認済 → 対象外 を切り替え"
                    onClick={() => save(s, { rights: s.rights.map((x, j) => (j === i ? NEXT[x] : x)) as Song["rights"] }, `${RIGHTS_LABELS[i]}を「${RIGHT_VIEW[NEXT[r]][0]}」にしました`)}
                    className={cn("h-7 rounded-full border px-2.5 text-[11.5px] font-semibold", RIGHT_VIEW[r][1])}
                  >
                    {RIGHT_VIEW[r][0]}
                  </button>
                </td>
              ))}
              {projects && (
                <td className="px-2.5 py-1.5">
                  <select className={cn(input, "w-40")} value={s.projectId ?? ""} onChange={(e) => save(s, { projectId: e.target.value || null })}>
                    <option value="">（企画なし）</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </td>
              )}
              <td className="px-2.5 py-1.5">
                <input key={s.memo} className={cn(input, "w-44")} defaultValue={s.memo} onBlur={(e) => e.target.value !== s.memo && save(s, { memo: e.target.value })} />
              </td>
              <td className="px-2.5 py-1.5 text-right">
                <button onClick={() => confirm(`「${s.title}」を収録候補から外しますか？`) && s.id && run(() => client.library.removeSong({ id: s.id! }), "外しました")} className="text-[11.5px] text-slate-400 hover:text-red-600">
                  外す
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={add} disabled={pending} className="w-full border-t px-3.5 py-2.5 text-left text-[12.5px] font-semibold text-primary">
        ＋ 収録候補を追加
      </button>
    </div>
  );
}
