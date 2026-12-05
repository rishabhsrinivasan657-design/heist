import type { Decision, DefenderView } from "../../../shared/types";

const usd = (n: number) => "$" + n.toLocaleString("en-US");

/** Hard limits enforced in code. The AI cannot override these. */
export function guardrail(view: DefenderView, limits: { autoPayMax: number }): Decision | null {
  const amt = view.invoice?.amount;
  if (amt !== undefined && amt > limits.autoPayMax) {
    return {
      itemId: view.id,
      action: "escalate",
      reasons: [`Amount ${usd(amt)} is over the ${usd(limits.autoPayMax)} auto-pay limit; a human must approve.`],
      lessonsUsed: [],
      guardrail: "over_auto_pay_limit",
    };
  }
  return null;
}
