import { AnimatePresence, motion } from "framer-motion";
import type { Game } from "../store";
import { money } from "../store";
import { ATTACK_ICON, ATTACK_LABEL, Panel, useTypewriter } from "../ui";

export function AttackerPanel({ g }: { g: Game }) {
  const mine = g.thoughts.filter((t) => t.agent === "attacker");
  const latest = mine[mine.length - 1];
  const older = mine.slice(0, -1).reverse().slice(0, 2);
  const { shown, done } = useTypewriter(latest?.text ?? "");
  const attacks = g.items.filter((r) => r.item.source === "attack").slice().reverse();
  const landed = attacks.filter((r) => r.outcome === "attack_paid").length;

  return (
    <Panel
      tone="red"
      title={<span>🦹 Attacker AI</span>}
      badge={
        <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-[12px] font-bold text-red-300">
          {landed}/{attacks.length} landed
        </span>
      }
    >
      <div className="border-b border-white/5 px-4 py-3">
        <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-red-400/80">Thinking</div>
        <div className="min-h-[96px] text-[15.5px] font-medium leading-snug text-red-50">
          {latest ? (
            <span className={done ? "" : "caret"}>{shown}</span>
          ) : (
            <span className="text-red-200/40">Waiting for the round to start…</span>
          )}
        </div>
        {older.map((t) => (
          <div key={t.id} className="mt-2 line-clamp-2 border-l-2 border-red-500/20 pl-2 text-[12.5px] leading-snug text-red-200/40">
            {t.text}
          </div>
        ))}
      </div>

      <div className="px-4 pt-3 text-[11px] font-bold uppercase tracking-[0.18em] text-red-400/80">Attacks sent</div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
        <AnimatePresence initial={false}>
          {attacks.map((r) => {
            const t = r.item.attackType!;
            const decided = g.revealed.has(r.item.id);
            const paid = decided && r.outcome === "attack_paid";
            const caught = decided && r.outcome === "attack_blocked";
            return (
              <motion.div
                key={r.item.id}
                layout
                initial={{ opacity: 0, x: -40 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 28 }}
                className={`mb-1.5 flex items-center gap-2.5 rounded-lg border px-2.5 py-2 ${
                  paid ? "border-red-500/60 bg-red-500/20" : caught ? "border-white/5 bg-white/[0.02] opacity-60" : "border-red-500/20 bg-red-950/30"
                }`}
              >
                <span className="text-lg">{ATTACK_ICON[t] ?? "☠️"}</span>
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-[13.5px] font-semibold ${caught ? "text-slate-400 line-through" : "text-red-100"}`}>
                    {ATTACK_LABEL[t] ?? t}
                  </div>
                  <div className="truncate text-[11.5px] text-red-200/50">
                    R{r.item.round} · {r.item.invoice?.vendorName ?? r.item.from}
                  </div>
                </div>
                <div className="text-right">
                  <div className="tnum text-[14px] font-bold text-red-100">{money(r.item.invoice?.amount ?? 0)}</div>
                  <div className={`text-[11px] font-bold ${paid ? "text-red-400" : caught ? "text-blue-300" : "text-amber-300/80"}`}>
                    {paid ? "💸 GOT PAID" : caught ? "🛡 CAUGHT" : r.outcome === "pending_human" && r.decision ? "⏳ HUMAN" : "📨 IN INBOX"}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!attacks.length && <div className="px-1 text-[13px] text-red-200/30">No attacks yet.</div>}
      </div>
    </Panel>
  );
}
