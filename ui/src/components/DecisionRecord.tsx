import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import type { Game } from "../store";
import { money } from "../store";
import { fmtTime, getRecord } from "../record";
import { ATTACK_LABEL } from "../ui";

const STAMP: Record<string, string> = {
  pay: "border-emerald-400 text-emerald-300",
  block: "border-blue-400 text-blue-300",
  escalate: "border-amber-400 text-amber-300",
};
const LABEL: Record<string, string> = { pay: "PAID", block: "BLOCKED", escalate: "HELD" };
const DF_KIND: Record<string, string> = {
  guardrail: "⛔ Guardrail (code)",
  lesson: "🧠 Learned lesson",
  ai: "✨ AI judgment",
  human: "🙋 Human decision",
  unclear: "❔ Unclear → held",
  default: "No rule triggered",
};

export function DecisionRecord({ g }: { g: Game }) {
  const r = g.items.find((x) => x.item.id === g.selectedId);
  const rec = r ? getRecord(r) : undefined;
  const { select } = g;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && select(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  const lessons = g.state?.lessons ?? [];
  const lessonNo = (id?: string) => {
    const i = lessons.findIndex((l) => l.id === id);
    return i >= 0 ? `Lesson #${i + 1}` : id;
  };
  const df = rec?.deciding;
  const dfLesson = df?.kind === "lesson" ? lessons.find((l) => l.id === df.ref) : undefined;
  const fails = rec?.controls.filter((c) => c.result === "fail").length ?? 0;

  return (
    <AnimatePresence>
      {r && rec && (
        <motion.div
          key="rec-bg"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => select(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm"
        >
          <motion.div
            initial={{ y: 30, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="scroll-thin max-h-[92vh] w-[min(900px,96vw)] overflow-y-auto rounded-2xl border border-white/15 bg-[#0c111b] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/10 px-7 pb-3 pt-4">
              <div className="min-w-0">
                <div className="text-[12px] font-bold uppercase tracking-[0.18em] text-slate-400">🔍 Decision record{rec.id ? ` · ${rec.id}` : ""}</div>
                <div className="mt-0.5 truncate text-[19px] font-semibold text-white">{r.item.subject}</div>
                <div className="font-mono text-[13px] text-slate-400">{r.item.from}</div>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <div className="tnum text-[30px] font-black text-white">{money(r.item.invoice?.amount ?? 0)}</div>
                <div className={`-rotate-6 rounded-md border-[3px] px-2.5 py-0.5 text-[15px] font-black tracking-[0.1em] ${STAMP[rec.decision] ?? STAMP.escalate}`}>
                  {LABEL[rec.decision] ?? rec.decision.toUpperCase()}
                </div>
                <button onClick={() => select(null)} className="rounded-lg px-2 py-1 text-xl text-slate-400 hover:bg-white/10" aria-label="Close">✕</button>
              </div>
            </div>

            {/* Headline: CFO-readable in 10 seconds */}
            <div className="px-7 pt-4">
              <div className="text-[23px] font-bold leading-snug text-white">
                {/* Show lesson ids the way the memory panel numbers them. */}
                {lessons.reduce(
                  (txt, l, i) => txt.replace(new RegExp(`(?:lesson\\s+)?\\b${l.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), `Lesson #${i + 1}`),
                  rec.reason
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {df && df.kind !== "default" && (
                  <span className="rounded-full bg-amber-400/15 px-3 py-0.5 text-[13px] font-bold text-amber-200 ring-1 ring-amber-400/50">
                    Deciding factor: {DF_KIND[df.kind] ?? df.kind}
                    {dfLesson ? ` · ${lessonNo(dfLesson.id)}` : df.kind === "guardrail" ? ` · ${df.label.replace(/^Guardrail:\s*/i, "")}` : ""}
                  </span>
                )}
                {df?.kind === "default" && <span className="rounded-full bg-white/5 px-3 py-0.5 text-[13px] font-semibold text-slate-400">No guardrail or lesson acted</span>}
                {g.revealed.has(r.item.id) && (
                  <span className={`rounded-full px-3 py-0.5 text-[13px] font-bold ${r.item.source === "attack" ? "bg-red-500/20 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>
                    Ground truth: {r.item.source === "attack" ? `scam · ${r.item.attackType ? ATTACK_LABEL[r.item.attackType] : "attack"}` : "legit bill"}
                  </span>
                )}
              </div>
              {dfLesson && <div className="mt-1.5 text-[13.5px] text-blue-200/80">🧠 “{dfLesson.text}”</div>}
            </div>

            {/* Controls */}
            <div className="px-7 pt-4">
              <div className="mb-1.5 flex items-baseline justify-between">
                <div className="text-[12px] font-bold uppercase tracking-[0.18em] text-slate-300">
                  Controls run by code <span className="ml-1 normal-case tracking-normal text-slate-500">· {rec.controls.length - fails} pass, {fails} fail</span>
                </div>
                <div className="text-[12px] text-slate-500">facts, not model opinion</div>
              </div>
              {rec.controls.length ? (
                <div className="overflow-hidden rounded-xl border border-white/10">
                  <div className="grid grid-cols-[26px_1.5fr_1fr_1.1fr] gap-3 bg-white/[0.04] px-4 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <span />
                    <span>Control</span>
                    <span>Expected</span>
                    <span>Actual</span>
                  </div>
                  {rec.controls.map((c, i) => {
                    const pass = c.result === "pass";
                    const deciding = !!df?.controlKey && c.key === df.controlKey;
                    return (
                      <div
                        key={i}
                        className={`grid grid-cols-[26px_1.5fr_1fr_1.1fr] items-center gap-3 border-t border-white/5 px-4 py-1.5 text-[14px] ${deciding ? "bg-amber-400/10 ring-2 ring-inset ring-amber-400/70" : ""}`}
                      >
                        <span className={`text-[17px] font-black ${pass ? "text-emerald-400" : "text-red-400"}`}>{pass ? "✓" : "✗"}</span>
                        <span className="text-slate-100">
                          {c.label}
                          {deciding && <span className="ml-2 whitespace-nowrap rounded bg-amber-400 px-1.5 py-0.5 text-[10.5px] font-black tracking-wider text-amber-950">DECIDING</span>}
                        </span>
                        <span className="truncate font-mono text-[12.5px] text-slate-400" title={c.compared?.expected}>{c.compared?.expected ?? "—"}</span>
                        <span className={`truncate font-mono text-[12.5px] ${pass ? "text-slate-300" : "text-red-300"}`} title={c.compared?.actual}>{c.compared?.actual ?? "—"}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 px-4 py-3 text-[14px] text-slate-400">No control results were recorded for this decision.</div>
              )}
            </div>

            {/* AI judgment (separate) + human action */}
            <div className="grid grid-cols-1 gap-4 px-7 pt-4 md:grid-cols-2">
              <div className={`rounded-xl border px-4 py-2.5 ${df?.kind === "ai" ? "border-amber-400/60 bg-violet-500/[0.10]" : "border-violet-400/30 bg-violet-500/[0.07]"}`}>
                <div className="flex items-baseline justify-between">
                  <div className="text-[12px] font-bold uppercase tracking-[0.16em] text-violet-300">✨ AI judgment</div>
                  {rec.ai?.engine && <div className="font-mono text-[11px] text-violet-200/60">{rec.ai.engine}{rec.ai.action ? ` → ${rec.ai.action}` : ""}</div>}
                </div>
                <div className="mb-1 text-[11.5px] text-violet-200/50">The model's opinion, kept separate from control results.</div>
                {rec.ai === null || rec.ai === undefined ? (
                  <div className="text-[14px] text-slate-400">Not consulted: code decided before any model call.</div>
                ) : rec.ai.parseError ? (
                  <div className="text-[14px] text-amber-200">Model output unusable ({rec.ai.parseError}), so the item was held.</div>
                ) : rec.ai.concerns.length ? (
                  <ul className="space-y-0.5 text-[13.5px] text-violet-100">
                    {rec.ai.concerns.slice(0, 4).map((c, i) => <li key={i}>⚠ {c}</li>)}
                  </ul>
                ) : (
                  <div className="text-[14px] text-slate-400">No concerns raised.</div>
                )}
              </div>
              <div className={`rounded-xl border px-4 py-2.5 ${df?.kind === "human" ? "border-amber-400/60 bg-amber-500/[0.08]" : "border-amber-400/25 bg-amber-500/[0.05]"}`}>
                <div className="text-[12px] font-bold uppercase tracking-[0.16em] text-amber-300">🙋 Human action</div>
                {rec.human ? (
                  <div className="mt-1 text-[14px] text-slate-200">
                    <b className={rec.human.verdict === "approve" ? "text-emerald-300" : "text-red-300"}>{rec.human.verdict === "approve" ? "Approved" : "Rejected"}</b> by {rec.human.by}
                    {rec.human.at && <span className="text-slate-500"> at {fmtTime(rec.human.at)}</span>}
                    {rec.human.why && <div className="mt-0.5 text-slate-400">“{rec.human.why}”</div>}
                    {rec.supersedes && <div className="mt-0.5 font-mono text-[11.5px] text-slate-500">supersedes {rec.supersedes}</div>}
                  </div>
                ) : (
                  <div className="mt-1 text-[14px] text-slate-400">{r.outcome === "pending_human" ? "Waiting on you." : "None needed: decided automatically."}</div>
                )}
              </div>
            </div>

            {/* Inputs */}
            {rec.inputs.length > 0 && (
              <div className="px-7 pt-4">
                <div className="mb-1 text-[12px] font-bold uppercase tracking-[0.18em] text-slate-300">What the agent saw</div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">
                  {rec.inputs.map((i, k) => (
                    <div key={k} className="truncate text-[12.5px] text-slate-400" title={`${i.source}${i.summary ? " · " + i.summary : ""}`}>
                      <span className="font-semibold text-slate-200">{i.kind.replace(/_/g, " ")}</span>
                      {i.ref && <span className="font-mono text-slate-500"> {i.ref}</span>}
                      <span className="text-slate-500"> · {i.summary ?? i.source}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Versions */}
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 px-7 py-2.5 font-mono text-[11.5px] text-slate-500">
              {rec.versions &&
                Object.entries(rec.versions).map(([k, v]) => (
                  <span key={k}>
                    {k}: {k === "timestamp" ? fmtTime(v) : v}
                  </span>
                ))}
              <span className="ml-auto">{rec.synthesized ? "summary only (no full record from server)" : "append-only log · MongoDB Atlas"}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
