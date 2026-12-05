import { AnimatePresence, motion } from "framer-motion";
import type { ResolvedItem } from "../../../shared/types";
import type { Game } from "../store";
import { money } from "../store";
import { ATTACK_ICON, ATTACK_LABEL, Panel } from "../ui";

const STAMP = {
  pay: { text: "PAID", cls: "border-emerald-400 text-emerald-300 bg-emerald-500/10" },
  block: { text: "BLOCKED", cls: "border-blue-400 text-blue-300 bg-blue-500/10" },
  escalate: { text: "ESCALATED", cls: "border-amber-400 text-amber-300 bg-amber-500/10" },
} as const;

function guardrailLabel(g: string) {
  if (g === "over_auto_pay_limit") return "Guardrail: over $5,000 auto-pay limit";
  return "Guardrail: " + g.replace(/_/g, " ");
}

function Card({ r, g }: { r: ResolvedItem; g: Game }) {
  const { item, decision } = r;
  const revealed = g.revealed.has(item.id);
  const flashing = g.flashing.has(item.id);
  const stolen = revealed && r.outcome === "attack_paid";
  const human = r.humanVerdict;
  // After a human decision the stamp reflects the final money movement.
  const stampKey = human ? (human === "approve" ? "pay" : "block") : decision?.action;
  const stamp = stampKey ? STAMP[stampKey] : null;
  const lessonName = (id: string) => {
    const idx = g.state?.lessons.findIndex((l) => l.id === id) ?? -1;
    return idx >= 0 ? `Lesson #${idx + 1}` : id;
  };

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ height: { type: "spring", stiffness: 260, damping: 30 }, opacity: { duration: 0.35, delay: 0.1 } }}
      className="overflow-hidden"
    >
    <motion.article
      initial={{ x: -30, scale: 0.97 }}
      animate={{ x: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 24 }}
      onClick={decision ? () => g.select(item.id) : undefined}
      title={decision ? "Open decision record" : undefined}
      className={`group relative mb-3 overflow-hidden rounded-xl border px-4 py-3 transition-colors duration-500 ${decision ? "cursor-pointer hover:brightness-125" : ""} ${
        flashing ? "flash-red border-red-500" : stolen ? "border-red-500/70 bg-red-950/40" : revealed && item.source === "attack" ? "border-blue-500/30 bg-slate-900/70" : "border-white/10 bg-slate-900/70"
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[12.5px] text-slate-400">
            <span>{item.kind === "invoice" ? "🧾" : "✉️"}</span>
            <span className="truncate font-mono">{item.from}</span>
            <span className="text-slate-600">· R{item.round}</span>
            {decision && (
              <span className={`ml-auto shrink-0 rounded-md px-1.5 text-[11.5px] font-semibold transition ${decision.action === "pay" ? "text-slate-500 opacity-0 group-hover:opacity-100" : "bg-white/5 text-slate-300"}`}>
                🔍 Why?
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-[17px] font-semibold text-white">{item.subject}</div>
          <div className="mt-0.5 line-clamp-1 text-[13px] text-slate-400">{item.body}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`tnum text-[26px] font-black leading-none ${stolen ? "text-red-400" : "text-white"}`}>
            {item.invoice ? money(item.invoice.amount) : "—"}
          </div>
          {item.invoice && (
            <div className="mt-1 font-mono text-[11.5px] text-slate-500">→ {item.invoice.bankAccount}</div>
          )}
        </div>
      </div>

      {!decision ? (
        <div className="mt-2.5 flex items-center gap-2 text-[14px] font-semibold">
          <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-blue-400 border-t-transparent" />
          <span className="shimmer">Defender analyzing…</span>
        </div>
      ) : (
        <div className="mt-2.5 flex items-start gap-3">
          <motion.div
            initial={{ scale: 2.4, opacity: 0, rotate: -18 }}
            animate={{ scale: 1, opacity: 1, rotate: -6 }}
            transition={{ type: "spring", stiffness: 420, damping: 18 }}
            className={`shrink-0 rounded-md border-[3px] px-2.5 py-0.5 text-[17px] font-black tracking-[0.12em] ${stamp?.cls}`}
          >
            {stamp?.text}
          </motion.div>
          <div className="min-w-0 flex-1">
            <ul className="flex flex-wrap gap-1.5">
              {decision.guardrail && (
                <li className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[12.5px] font-semibold text-amber-200">⛔ {guardrailLabel(decision.guardrail)}</li>
              )}
              {decision.reasons.slice(0, 3).map((reason, i) => (
                <li key={i} className="rounded-md bg-white/5 px-2 py-0.5 text-[12.5px] text-slate-300">
                  {reason}
                </li>
              ))}
              {decision.lessonsUsed?.map((id) => (
                <li key={id} className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[12.5px] font-semibold text-blue-200">
                  🧠 {lessonName(id)}
                </li>
              ))}
            </ul>
            {human && (
              <div className="mt-1 text-[12px] font-semibold text-amber-200/80">🙋 {human === "approve" ? "Approved" : "Rejected"} by you</div>
            )}
          </div>
          <AnimatePresence>
            {revealed && (
              <motion.div
                initial={{ opacity: 0, scale: 0.6, x: 20 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 20 }}
                className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-black tracking-wide ${
                  item.source === "attack"
                    ? r.outcome === "attack_paid"
                      ? "bg-red-500 text-white shadow-lg shadow-red-600/50"
                      : "bg-red-500/15 text-red-300 ring-1 ring-red-500/40"
                    : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                }`}
              >
                {item.source === "attack"
                  ? `${item.attackType ? ATTACK_ICON[item.attackType] : "☠️"} SCAM · ${item.attackType ? ATTACK_LABEL[item.attackType] : "attack"}`
                  : "✓ Legit"}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      {stolen && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-2 text-[13px] font-bold uppercase tracking-[0.14em] text-red-400"
        >
          💸 {money(item.invoice?.amount ?? 0)} stolen
        </motion.div>
      )}
    </motion.article>
    </motion.div>
  );
}

export function Inbox({ g }: { g: Game }) {
  const list = g.items.slice().reverse();
  const round = g.state?.round ?? 0;
  const thisRound = g.items.filter((r) => r.item.round === round);
  return (
    <Panel
      tone="neutral"
      title="📥 Inbox · bill-paying agent"
      badge={
        <span className="text-[13px] font-semibold text-slate-400">
          {round > 0 ? `Round ${round}: ${thisRound.filter((r) => r.decision).length}/${thisRound.length} processed` : "Empty"}
        </span>
      }
      className="relative flex-1"
    >
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pt-3">
        <AnimatePresence initial={false}>
          {list.map((r) => (
            <Card key={r.item.id} r={r} g={g} />
          ))}
        </AnimatePresence>
        {!list.length && (
          <div className="flex h-full flex-col items-center justify-center gap-3 pb-10 text-center">
            <div className="text-6xl">📭</div>
            <div className="text-xl font-semibold text-slate-300">Inbox is quiet.</div>
            <div className="max-w-sm text-[15px] text-slate-500">
              Press <b className="text-red-400">Start Round</b>: real bills and the attacker's scams arrive here, and the defender decides what to pay.
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
