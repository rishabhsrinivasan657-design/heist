// Light-theme decision-record drawer (traceability). Slides in from the right; never covers the whole board.
import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import type { Game } from "../store";
import { money } from "../store";
import { fmtTime, getRecord } from "../record";
import { ATTACK_LABEL } from "../ui";

const DECISION: Record<string, { text: string; cls: string }> = {
  pay: { text: "Paid", cls: "bg-green-50 text-green-700 ring-green-600/20" },
  block: { text: "Blocked", cls: "bg-indigo-50 text-indigo-700 ring-indigo-600/20" },
  escalate: { text: "Held for review", cls: "bg-slate-100 text-slate-700 ring-slate-500/20" },
};
const DF: Record<string, string> = {
  guardrail: "Spending limit (code rule)",
  lesson: "Learned rule",
  ai: "AI judgment",
  human: "Human decision",
  unclear: "Unclear, so held",
  default: "No rule applied",
};

export function RecordDrawer({ g }: { g: Game }) {
  const r = g.items.find((x) => x.item.id === g.selectedId) ?? (g.checked && g.checked.item.id === g.selectedId ? g.checked : undefined);
  const rec = r ? getRecord(r) : undefined;
  const { select } = g;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && select(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);
  const lessons = g.state?.lessons ?? [];
  const ruleNo = (id?: string) => lessons.findIndex((l) => l.id === id) + 1;
  const reason = rec
    ? lessons.reduce((t, l, i) => t.replace(new RegExp(`(?:lesson\\s+)?\\b${l.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), `rule ${i + 1}`), rec.reason)
    : "";
  const df = rec?.deciding;
  const dfLesson = df?.kind === "lesson" ? lessons.find((l) => l.id === df.ref) : undefined;

  return (
    <AnimatePresence>
      {r && rec && (
        <>
          <motion.div key="bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => select(null)} className="fixed inset-0 z-40 bg-slate-900/20" />
          <motion.aside
            key="drawer"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-y-0 right-0 z-50 flex w-[min(640px,100vw)] flex-col border-l border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-slate-500">Decision record</div>
                <div className="mt-0.5 truncate text-[17px] font-semibold text-slate-900">{r.item.subject}</div>
                <div className="truncate text-[13px] text-slate-500">
                  {r.item.from} · {money(r.item.invoice?.amount ?? 0)}
                </div>
              </div>
              <button onClick={() => select(null)} className="rounded-md px-2 py-1 text-[13px] text-slate-500 hover:bg-slate-100" aria-label="Close">
                Close
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              <section>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-0.5 text-[12.5px] font-semibold ring-1 ring-inset ${(DECISION[rec.decision] ?? DECISION.escalate).cls}`}>
                    {(DECISION[rec.decision] ?? DECISION.escalate).text}
                  </span>
                  {g.revealed.has(r.item.id) && (
                    <span className="text-[12.5px] text-slate-500">
                      Actually:{" "}
                      <span className={r.outcome === "attack_paid" ? "font-semibold text-red-600" : "font-medium text-slate-700"}>
                        {r.item.source === "attack" ? `a scam (${r.item.attackType ? ATTACK_LABEL[r.item.attackType].toLowerCase() : "attack"})` : "a real bill"}
                      </span>
                    </span>
                  )}
                </div>
                <p className="mt-2 text-[18px] leading-snug text-slate-900">{reason}</p>
                {df && df.kind !== "default" && (
                  <p className="mt-2 text-[13px] text-slate-600">
                    Deciding factor: <span className="font-medium text-slate-900">{DF[df.kind] ?? df.kind}</span>
                    {dfLesson && <> · rule {ruleNo(dfLesson.id)}: “{dfLesson.text}”</>}
                  </p>
                )}
              </section>

              <section>
                <h3 className="text-[13px] font-semibold text-slate-900">Checks run by code</h3>
                <p className="text-[12.5px] text-slate-500">Facts compared against company records, not the model's opinion.</p>
                {rec.controls.length ? (
                  <table className="mt-2 w-full table-fixed text-left text-[13px]">
                    <thead className="text-[11.5px] text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="w-[44%] py-1.5 font-medium">Check</th>
                        <th className="py-1.5 font-medium">Expected</th>
                        <th className="py-1.5 font-medium">Found</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rec.controls.map((c, i) => {
                        const pass = c.result === "pass";
                        const deciding = !!df?.controlKey && df.controlKey === c.key;
                        return (
                          <tr key={i} className={`border-b border-slate-100 align-top ${deciding ? "bg-indigo-50" : ""}`}>
                            <td className="py-1.5 pr-2">
                              <span className={`mr-1.5 inline-block w-3 font-semibold ${pass ? "text-green-600" : "text-red-600"}`}>{pass ? "✓" : "✕"}</span>
                              <span className="text-slate-800">{c.label}</span>
                              {deciding && <span className="ml-1.5 text-[11px] font-semibold text-indigo-700">deciding</span>}
                            </td>
                            <td className="truncate py-1.5 pr-2 font-mono text-[12px] text-slate-500" title={c.compared?.expected}>{c.compared?.expected ?? "—"}</td>
                            <td className={`truncate py-1.5 font-mono text-[12px] ${pass ? "text-slate-700" : "text-red-600"}`} title={c.compared?.actual}>{c.compared?.actual ?? "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <p className="mt-2 text-[13px] text-slate-500">No check results recorded.</p>
                )}
              </section>

              <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h3 className="text-[13px] font-semibold text-slate-900">AI judgment</h3>
                  <p className="text-[12.5px] text-slate-500">The model's view, kept separate from the checks.</p>
                  <div className="mt-1.5 text-[13px] text-slate-700">
                    {!rec.ai ? (
                      "Not consulted. A code rule decided first."
                    ) : rec.ai.parseError ? (
                      `Model output unusable (${rec.ai.parseError}), so it was held.`
                    ) : rec.ai.concerns.length ? (
                      <ul className="list-disc space-y-0.5 pl-4">
                        {rec.ai.concerns.slice(0, 4).map((c, i) => <li key={i}>{c}</li>)}
                      </ul>
                    ) : (
                      "No concerns raised."
                    )}
                  </div>
                </div>
                <div>
                  <h3 className="text-[13px] font-semibold text-slate-900">Human action</h3>
                  <p className="text-[12.5px] text-slate-500">Who approved or overrode it.</p>
                  <div className="mt-1.5 text-[13px] text-slate-700">
                    {rec.human ? (
                      <>
                        {rec.human.verdict === "approve" ? "Approved" : "Rejected"} by {rec.human.by}
                        {rec.human.at && <> at {fmtTime(rec.human.at)}</>}
                        {rec.human.why && <div className="text-slate-500">“{rec.human.why}”</div>}
                      </>
                    ) : g.checked?.item.id === r.item.id ? (
                      "None. Assessment only, nothing was paid."
                    ) : r.outcome === "pending_human" ? (
                      "Waiting on you."
                    ) : (
                      "None needed."
                    )}
                  </div>
                </div>
              </section>

              {rec.inputs.length > 0 && (
                <section>
                  <h3 className="text-[13px] font-semibold text-slate-900">What the agent looked at</h3>
                  <ul className="mt-1.5 space-y-1 text-[12.5px] text-slate-600">
                    {rec.inputs.map((i, k) => (
                      <li key={k} className="truncate" title={i.summary ?? i.source}>
                        <span className="font-medium capitalize text-slate-800">{i.kind.replace(/_/g, " ")}</span> · {i.summary ?? i.source}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 px-6 py-3 font-mono text-[11px] text-slate-400">
              {rec.versions && Object.entries(rec.versions).map(([k, v]) => <span key={k}>{k}: {k === "timestamp" ? fmtTime(v) : v}</span>)}
              {rec.id && <span>id: {rec.id}</span>}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
