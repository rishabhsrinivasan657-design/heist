import { AnimatePresence, motion } from "framer-motion";
import type { Game } from "../store";
import { Panel } from "../ui";
import { money } from "../store";
import { fmtTime, lessonTriggerItemId } from "../record";

export function DefenderPanel({ g }: { g: Game }) {
  const lessons = (g.state?.lessons ?? []).slice();
  // Proposed first (needs action), then active (newest first), then rejected.
  const rank = { proposed: 0, active: 1, rejected: 2 } as const;
  const sorted = lessons
    .map((l, i) => ({ l, n: i + 1 }))
    .sort((a, b) => rank[a.l.status] - rank[b.l.status] || b.n - a.n);
  const active = lessons.filter((l) => l.status === "active").length;
  const thought = g.thoughts.filter((t) => t.agent === "defender").slice(-1)[0];

  return (
    <Panel
      tone="blue"
      title={<span>🛡️ Defender memory</span>}
      badge={
        <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[12px] font-bold text-blue-300">
          {active} active
        </span>
      }
    >
      <AnimatePresence>
        {thought && (
          <motion.div
            key={thought.id}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="border-b border-white/5 px-4 py-2.5 text-[13.5px] italic leading-snug text-blue-100/80"
          >
            💭 {thought.text}
          </motion.div>
        )}
      </AnimatePresence>
      {g.proposedLessons.length > 1 && (
        <div className="px-3 pt-3">
          <button
            onClick={() => g.proposedLessons.forEach((l) => g.decideLesson(l.id, "approve"))}
            className="w-full rounded-lg border border-blue-400/50 bg-blue-500/15 py-1.5 text-[13.5px] font-bold text-blue-200 transition hover:bg-blue-500/30"
          >
            ✓ Approve all {g.proposedLessons.length} lessons
          </button>
        </div>
      )}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <AnimatePresence initial={false}>
          {sorted.map(({ l, n }) => {
            const glowing = !!g.glowingLessons[l.id];
            return (
              <motion.div
                key={l.id}
                layout
                initial={{ opacity: 0, x: 40, scale: 0.95 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 26 }}
                className={`mb-2.5 rounded-xl border px-3.5 py-3 ${
                  l.status === "proposed"
                    ? "pulse-amber border-amber-400/50 bg-amber-500/10"
                    : l.status === "active"
                      ? `border-blue-400/40 bg-blue-500/10 ${glowing ? "glow-blue" : ""}`
                      : "border-white/5 bg-white/[0.02] opacity-45"
                }`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className={`text-[12px] font-bold uppercase tracking-[0.14em] ${l.status === "proposed" ? "text-amber-300" : l.status === "active" ? "text-blue-300" : "text-slate-500"}`}>
                    Lesson #{n} · R{l.round}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-black tracking-wider ${
                      l.status === "proposed"
                        ? "bg-amber-400/20 text-amber-200"
                        : l.status === "active"
                          ? glowing
                            ? "bg-blue-400 text-blue-950"
                            : "bg-blue-500/20 text-blue-200"
                          : "bg-white/5 text-slate-500"
                    }`}
                  >
                    {l.status === "proposed" ? "NEEDS APPROVAL" : l.status === "active" ? (glowing ? "⚡ USED" : "ACTIVE") : "REJECTED"}
                  </span>
                </div>
                <div className={`text-[14.5px] leading-snug ${l.status === "rejected" ? "text-slate-500 line-through" : "text-slate-100"}`}>{l.text}</div>
                {(() => {
                  const id = lessonTriggerItemId(l);
                  const src = g.items.find((x) => x.item.id === id);
                  return (
                    <div className="mt-1.5 text-[12px] leading-snug text-slate-400">
                      <button
                        onClick={() => src && g.select(src.item.id)}
                        className={`text-left ${src ? "hover:text-slate-200" : ""}`}
                        title="Open the decision record that fooled the defender"
                      >
                        ↳ Triggered by <span className="font-semibold text-slate-300 underline decoration-dotted underline-offset-2">{src ? `"${src.item.subject}"` : id}</span>
                        {src?.decision && (
                          <span className="text-red-300">
                            {" "}· {src.outcome === "attack_paid" ? "PAID" : src.decision.action.toUpperCase()}
                            {src.item.invoice ? ` ${money(src.item.invoice.amount)}` : ""}
                          </span>
                        )}
                      </button>
                      {l.status !== "proposed" && l.decidedBy && (
                        <div className={l.status === "active" ? "text-blue-200/50" : "text-slate-500"}>
                          {l.status === "active" ? "✓ Approved" : "✗ Rejected"} by {l.decidedBy}
                          {l.decidedAt ? ` · ${fmtTime(l.decidedAt)}` : ""}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {l.status === "proposed" && (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      onClick={() => g.decideLesson(l.id, "approve")}
                      className="flex-1 rounded-lg bg-blue-500 py-1.5 text-[14px] font-bold text-white transition hover:bg-blue-400"
                    >
                      ✓ Approve
                    </button>
                    <button
                      onClick={() => g.decideLesson(l.id, "reject")}
                      className="rounded-lg border border-white/15 px-3 py-1.5 text-[14px] font-semibold text-slate-300 transition hover:bg-white/10"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!lessons.length && (
          <div className="px-2 pt-6 text-center text-[14px] leading-relaxed text-blue-200/40">
            No lessons yet.
            <br />
            Every scam that gets through becomes a lesson. You approve it before it goes live.
          </div>
        )}
      </div>
      <div className="border-t border-white/5 px-4 py-2 text-[11.5px] text-blue-200/40">Stored in MongoDB Atlas · reasoning by Gemini</div>
    </Panel>
  );
}
