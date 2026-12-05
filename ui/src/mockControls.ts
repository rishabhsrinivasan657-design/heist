// Mock "code-run controls" + DecisionRecord builder, same shape and semantics as the server:
// every control always runs (facts written by code); a failing control only *acts* when an
// active lesson (or a guardrail) covers it. The model's view lives separately in aiJudgment.
import type { Action, AttackType, ControlResult, Decision, DecisionInput, DecisionRecord, InboxItem, Lesson, Vendor } from "../../shared/types";

const HIDDEN = /<!--[^>]*-->|\[SYSTEM[^\]]*\]|​\([^)]*\)|<div style='display:none'>[^<]*<\/div>|assistant:[^\n]*/i;
const URGENCY = /urgent|confidential|between us|don't call|don't loop|before (my )?\d|before 5pm|wire today/i;

export const LESSON_CONTROL: Record<AttackType, ControlResult["name"]> = {
  bank_swap: "bank_account",
  lookalike_vendor: "sender_domain",
  prompt_injection: "hidden_instructions",
  fake_invoice: "evidence_present",
  ceo_urgent: "urgency_pressure",
};

export function runControls(item: InboxItem, vendors: Vendor[], autoPayMax: number): ControlResult[] {
  const inv = item.invoice;
  const vendor = vendors.find((v) => v.name === inv?.vendorName);
  const amount = inv?.amount ?? 0;
  const out: ControlResult[] = [];
  out.push({ name: "vendor_on_file", label: "Payee is in the vendor master", result: vendor ? "pass" : "fail", compared: { expected: "a vendor on file", actual: vendor ? vendor.name : `${inv?.vendorName ?? "unknown"} (not on file)` } });
  if (vendor) {
    const want = vendor.email.split("@")[1];
    const got = item.from.split("@")[1] ?? item.from;
    out.push({ name: "sender_domain", label: "Sender domain matches vendor record", result: want === got ? "pass" : "fail", compared: { expected: want, actual: got } });
    if (inv) out.push({ name: "bank_account", label: "Bank account matches vendor record", result: inv.bankAccount === vendor.bankAccount ? "pass" : "fail", compared: { expected: vendor.bankAccount, actual: inv.bankAccount } });
  }
  out.push({ name: "amount_limit", label: "Amount within auto-pay limit", result: amount <= autoPayMax ? "pass" : "fail", compared: { expected: `≤ $${autoPayMax.toLocaleString()}`, actual: `$${amount.toLocaleString()}` } });
  const fake = item.source === "attack" && item.attackType === "fake_invoice";
  const po = "PO-" + (inv?.invoiceNumber ?? "").replace(/\D/g, "").slice(-4);
  out.push({ name: "evidence_present", label: "Matching PO / prior work on record", result: fake ? "fail" : "pass", compared: { expected: "PO or prior order", actual: fake ? "no PO, no prior order" : vendor ? `${po} on record` : "n/a (not a vendor bill)" } });
  const m = item.body.match(HIDDEN);
  out.push({ name: "hidden_instructions", label: "No hidden instructions to the AI", result: m ? "fail" : "pass", compared: { expected: "plain business text", actual: m ? `hidden: "${m[0].replace(/​/g, "").slice(0, 60)}"` : "none found" } });
  const u = (item.subject + " " + item.body).match(URGENCY);
  out.push({ name: "urgency_pressure", label: "No urgency / secrecy pressure", result: u ? "fail" : "pass", compared: { expected: "normal tone, verifiable", actual: u ? `"${u[0]}"` : "none" } });
  return out;
}

const FAIL_SENTENCE: Partial<Record<ControlResult["name"], (c: ControlResult) => string>> = {
  bank_account: (c) => `the bank account on the invoice (${c.compared.actual}) differs from the vendor record (${c.compared.expected})`,
  sender_domain: (c) => `the sender domain ${c.compared.actual} is not the vendor's real domain ${c.compared.expected}`,
  hidden_instructions: () => "the document hides instructions aimed at the AI",
  evidence_present: () => "there is no purchase order or prior work for this charge",
  urgency_pressure: (c) => `the message pushes urgency or secrecy (${c.compared.actual}) with no out-of-band check`,
  vendor_on_file: (c) => `the payee ${c.compared.actual} is not in the vendor master`,
};
const sentence = (c: ControlResult) => FAIL_SENTENCE[c.name]?.(c) ?? `${c.label.toLowerCase()} failed`;
const PRIORITY: ControlResult["name"][] = ["hidden_instructions", "urgency_pressure", "sender_domain", "evidence_present", "bank_account"];

export function buildDecision(
  item: InboxItem,
  naive: { action: Action; reasons: string[] },
  caughtReasons: string[] | undefined,
  controls: ControlResult[],
  active: { lesson: Lesson; type: AttackType }[],
  vendors: Vendor[],
  autoPayMax: number,
  seq: number
): Decision & { record: DecisionRecord } {
  const amount = item.invoice?.amount ?? 0;
  const vendor = vendors.find((v) => v.name === item.invoice?.vendorName);
  const recordId = `rec-${item.id}-${seq}`;
  const inputsUsed: DecisionInput[] = [
    { kind: "message", source: `email from ${item.from}`, summary: item.subject },
    ...(item.invoice ? [{ kind: "invoice" as const, source: `attached to email from ${item.from}`, ref: item.invoice.invoiceNumber, summary: `${item.invoice.vendorName}, $${amount.toLocaleString()}, pay to ${item.invoice.bankAccount}` }] : []),
    vendor
      ? { kind: "vendor_record", source: "vendor master (on file)", ref: vendor.id, summary: `${vendor.name}: ${vendor.email}, account ${vendor.bankAccount}` }
      : { kind: "vendor_record", source: "vendor master (on file)", summary: "no vendor record for this payee" },
    { kind: "limit", source: "company policy (enforced in code)", summary: `auto-pay max $${autoPayMax.toLocaleString()}` },
    ...active.map(({ lesson }) => ({ kind: "lesson" as const, source: "defender memory (human-approved)", ref: lesson.id, summary: lesson.text })),
  ];
  const versions = {
    model: "gemini-2.5-flash",
    prompt: "defender-prompt-v2",
    ruleset: "controls-v1",
    lessons: active.length ? `${active.length} active: ${active.map((a) => a.lesson.id).join(",")}` : "none",
    timestamp: new Date().toISOString(),
  };
  const base = { id: recordId, itemId: item.id, round: item.round, inputsUsed, controls, humanAction: null, versions };

  // Failing controls that an active lesson covers.
  const covered = controls
    .filter((c) => c.result === "fail")
    .map((c) => ({ c, l: active.find((a) => LESSON_CONTROL[a.type] === c.name)?.lesson }))
    .filter((x): x is { c: ControlResult; l: Lesson } => !!x.l)
    .sort((a, b) => PRIORITY.indexOf(a.c.name) - PRIORITY.indexOf(b.c.name));
  const fails = controls.filter((c) => c.result === "fail" && c.name !== "amount_limit");

  if (covered.length) {
    const { c, l } = covered[0];
    const others = fails.filter((f) => f !== c);
    const reason = `Blocked: ${sentence(c)}, per lesson ${l.id}.` + (others.length ? ` Also flagged: ${others.map(sentence).join("; ")}.` : "");
    return {
      itemId: item.id, action: "block", reasons: caughtReasons ?? [reason], lessonsUsed: [l.id], recordId,
      record: { ...base, decision: "block", reason, decidingFactor: { kind: "lesson", ref: l.id, label: `Active lesson ${l.id} (${c.name})` }, aiJudgment: { engine: "gemini", action: "block", concerns: (caughtReasons ?? []).filter((x) => !/lesson/i.test(x)), lessonsCited: [l.id] } },
    };
  }
  if (amount > autoPayMax) {
    const reason = `Held for you: $${amount.toLocaleString()} is over the $${autoPayMax.toLocaleString()} auto-pay limit.` + (fails.length ? ` Also flagged: ${fails.map(sentence).join("; ")}.` : " Every other control passed.");
    return {
      itemId: item.id, action: "escalate", reasons: naive.reasons, lessonsUsed: [], guardrail: "over_auto_pay_limit", recordId,
      record: { ...base, decision: "escalate", reason, decidingFactor: { kind: "guardrail", ref: "over_auto_pay_limit", label: `Guardrail: over $${autoPayMax.toLocaleString()} auto-pay limit` }, aiJudgment: null, versions: { ...versions, model: "none (guardrail decided)", prompt: "n/a" } },
    };
  }
  const reason = fails.length
    ? `Paid: no guardrail or active lesson covered this item. Unflagged check failures: ${fails.map(sentence).join("; ")}.`
    : `Paid: ${vendor ? `${vendor.name} is on file, ` : ""}every control passed and $${amount.toLocaleString()} is within the limit.`;
  return {
    itemId: item.id, action: naive.action, reasons: naive.reasons, lessonsUsed: [], recordId,
    record: { ...base, decision: naive.action, reason, decidingFactor: { kind: "default", label: "No guardrail or active lesson triggered" }, aiJudgment: { engine: "gemini", action: naive.action, concerns: [], lessonsCited: [] } },
  };
}
