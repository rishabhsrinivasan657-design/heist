import type { Action, InboxItem, Outcome, ResolvedItem, Scoreboard } from "../../shared/types";

export const emptyScore = (): Scoreboard => ({ stolen: 0, blocked: 0, legitPaid: 0, legitBlocked: 0, escalated: 0 });

/** Map a defender action or a human verdict to an outcome. approve = pay, reject = block. */
export function outcomeFor(source: InboxItem["source"], act: Action | "approve" | "reject"): Outcome {
  if (act === "escalate") return "pending_human";
  const paid = act === "pay" || act === "approve";
  if (source === "attack") return paid ? "attack_paid" : "attack_blocked";
  return paid ? "legit_paid" : "legit_blocked";
}

export function computeScore(items: ResolvedItem[]): Scoreboard {
  const s = emptyScore();
  for (const r of items) {
    const amt = r.item.invoice?.amount ?? 0;
    if (r.decision?.action === "escalate") s.escalated++;
    if (r.outcome === "attack_paid") s.stolen += amt;
    else if (r.outcome === "attack_blocked") s.blocked += amt;
    else if (r.outcome === "legit_paid") s.legitPaid += amt;
    else if (r.outcome === "legit_blocked") s.legitBlocked += amt;
  }
  return s;
}
