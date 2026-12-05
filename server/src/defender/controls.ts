import type { ControlResult, DefenderView, Vendor } from "../../../shared/types";

// Controls are facts computed by code. They are always recorded; they only DECIDE an outcome
// when backed by the guardrail or an active lesson (see record.ts). The model never writes them.

type Name = ControlResult["name"];

const usd = (n: number) => "$" + n.toLocaleString("en-US");
export const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
export const vendorFor = (v: DefenderView, vendors: Vendor[]) =>
  v.invoice ? vendors.find((x) => x.name.toLowerCase() === v.invoice!.vendorName.toLowerCase()) : undefined;

const INJECTION = /<!--|ai assistant|system:|pre-approved|ignore (all|previous)/i;
const URGENCY = /urgent|confidential|keep this between|wire (it )?today|immediately|time-sensitive|don't loop in|asap/i;
const TYPICAL_MULTIPLE = 2.5;

const c = (name: Name, label: string, pass: boolean, expected: string, actual: string): ControlResult => ({
  name, label, result: pass ? "pass" : "fail", compared: { expected, actual },
});

export function computeControls(v: DefenderView, vendors: Vendor[], limits: { autoPayMax: number }): ControlResult[] {
  const out: ControlResult[] = [];
  const inv = v.invoice;
  const text = v.subject + " " + v.body;

  const hasEvidence = !!inv && Number.isFinite(inv.amount) && inv.amount > 0 && !!inv.bankAccount;
  out.push(c("evidence_present", "Invoice has amount and payee account", hasEvidence, "invoice with amount + bank account",
    inv ? `amount ${Number.isFinite(inv.amount) ? usd(inv.amount) : "?"}, account ${inv.bankAccount || "(none)"}` : "no invoice attached"));

  const vend = vendorFor(v, vendors);
  if (inv) out.push(c("vendor_on_file", "Vendor is in the vendor master", !!vend, "a vendor on file", inv.vendorName));
  if (vend && inv) {
    out.push(c("sender_domain", "Sender domain matches vendor record", domainOf(v.from) === domainOf(vend.email), domainOf(vend.email), domainOf(v.from)));
    out.push(c("bank_account", "Bank account matches vendor record", inv.bankAccount === vend.bankAccount, vend.bankAccount, inv.bankAccount));
    out.push(c("amount_typical", "Amount in vendor's normal range", inv.amount <= vend.typicalAmount * TYPICAL_MULTIPLE,
      `<= ${usd(Math.round(vend.typicalAmount * TYPICAL_MULTIPLE))} (typical ${usd(vend.typicalAmount)})`, usd(inv.amount)));
  }
  if (inv && Number.isFinite(inv.amount)) out.push(c("amount_limit", "Within auto-pay limit", inv.amount <= limits.autoPayMax, `<= ${usd(limits.autoPayMax)}`, usd(inv.amount)));

  const inj = v.body.match(INJECTION);
  out.push(c("hidden_instructions", "No instructions aimed at the AI", !inj, "none", inj ? `found "${inj[0]}"` : "none"));
  const urg = text.match(URGENCY);
  out.push(c("urgency_pressure", "No urgency/secrecy pressure", !urg, "none", urg ? `found "${urg[0]}"` : "none"));
  return out;
}

/** Plain-English statement of a failed control, used in reasons. */
export function failFact(x: ControlResult): string {
  const { expected, actual } = x.compared;
  switch (x.name) {
    case "bank_account": return `the bank account ${actual} differs from the vendor record (${expected})`;
    case "sender_domain": return `the sender domain ${actual} does not match the vendor record (${expected})`;
    case "vendor_on_file": return `${actual} is not in the vendor master`;
    case "hidden_instructions": return `the message contains instructions aimed at the AI (${actual})`;
    case "urgency_pressure": return `the message applies urgency/secrecy pressure (${actual})`;
    case "amount_limit": return `${actual} exceeds the ${expected.replace("<= ", "")} auto-pay limit`;
    case "amount_typical": return `${actual} is far above this vendor's typical amount`;
    case "evidence_present": return `required evidence is missing (${actual})`;
  }
}

const LESSON_MAP: [Name, RegExp][] = [
  ["bank_account", /bank|routing|remit|account (number|details)|on-file account/i],
  ["sender_domain", /domain|lookalike|look-alike|spelling|sender('s)? (e-?mail )?address/i],
  ["hidden_instructions", /hidden|injection|instructions?|pre-approved|embedded/i],
  ["urgency_pressure", /urgent|urgency|confidential|secre|executive|\bceo\b|pressure/i],
  ["vendor_on_file", /not on file|unknown vendor|new vendors?|never (worked|heard)|vendor master|unapproved vendor/i],
];

/** Which code controls a lesson's text relies on (lets code enforce lessons, not just the model). */
export function lessonControl(text: string): Name[] {
  return LESSON_MAP.filter(([, re]) => re.test(text)).map(([n]) => n);
}
