import { AnimatePresence, motion } from "framer-motion";
import type { Game } from "../store";
import { money } from "../store";

/** Floating card over the inbox for escalated payments. Doesn't block the rest of the screen. */
export function HumanQueue({ g }: { g: Game }) {
  const q = g.escalations;
  const r = q[0];
  const vendor = r && g.state?.vendors.find((v) => v.name === r.item.invoice?.vendorName);
  const accountMatches = vendor && r?.item.invoice ? vendor.bankAccount === r.item.invoice.bankAccount : undefined;

  return (
    <AnimatePresence>
      {r && (
        <>
          <motion.div
            key="dim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-10 rounded-2xl bg-black/45 backdrop-blur-[2px]"
          />
          <motion.div
            key={r.item.id}
            initial={{ opacity: 0, y: 60, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 300, damping: 26 }}
            className="absolute inset-x-6 bottom-6 z-20 rounded-2xl border-2 border-amber-400/70 bg-[#17130a]/95 p-5 shadow-2xl shadow-amber-900/40"
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[13px] font-black uppercase tracking-[0.18em] text-amber-300">🙋 Needs your call</div>
              {q.length > 1 && <div className="text-[13px] font-semibold text-amber-200/70">+{q.length - 1} more in queue</div>}
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="truncate text-[20px] font-bold text-white">{r.item.subject}</div>
                <div className="mt-0.5 font-mono text-[13px] text-slate-400">{r.item.from}</div>
              </div>
              <div className="tnum shrink-0 text-[34px] font-black leading-none text-amber-200">{money(r.item.invoice?.amount ?? 0)}</div>
            </div>
            <ul className="mt-3 space-y-1 text-[14px] text-slate-200">
              {r.decision?.guardrail && <li>⛔ {r.decision.guardrail === "over_auto_pay_limit" ? "Over the $5,000 auto-pay limit: a human must sign off" : r.decision.guardrail}</li>}
              {r.decision?.reasons.slice(0, 3).map((x, i) => <li key={i}>• {x}</li>)}
              {accountMatches !== undefined && (
                <li className={accountMatches ? "text-emerald-300" : "text-red-300"}>
                  {accountMatches ? "✓ Bank account matches on-file" : `✗ Bank account differs from on-file (${vendor!.bankAccount})`}
                </li>
              )}
            </ul>
            <div className="mt-4 flex gap-3">
              <button
                onClick={() => g.decideEscalation(r.item.id, "approve")}
                disabled={g.busy}
                className="flex-1 rounded-xl bg-emerald-500 py-3 text-[17px] font-bold text-emerald-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                ✓ Approve &amp; pay
              </button>
              <button
                onClick={() => g.decideEscalation(r.item.id, "reject")}
                disabled={g.busy}
                className="flex-1 rounded-xl bg-red-500/90 py-3 text-[17px] font-bold text-white transition hover:bg-red-500 disabled:opacity-60"
              >
                ✗ Reject
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
