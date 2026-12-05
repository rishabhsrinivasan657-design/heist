import type { Action, AiJudgment, Decision, DecidingFactor, DecisionInput, DecisionRecord, DefenderView, HumanAction, Lesson, Vendor } from "../../../shared/types";
import { computeControls, failFact, lessonControl, vendorFor } from "./controls";
import { guardrail } from "./guardrail";

export const PROMPT_VERSION = "defender-prompt-v2";
export const RULESET_VERSION = "controls-v1";

/** What the model said, as seen by code. "skipped" = guardrail fired first; "none" = no model (rules-only). */
export type AiInput =
  | { kind: "skipped" }
  | { kind: "none" }
  | { kind: "unparseable"; error: string }
  | { kind: "ok"; action: Action; reasons: string[]; lessonsUsed: string[]; concerns: string[] };

type Args = { view: DefenderView; vendors: Vendor[]; limits: { autoPayMax: number }; activeLessons: Lesson[]; ai: AiInput; model: string };

const usd = (n: number) => "$" + n.toLocaleString("en-US");
const verb = (a: Action) => (a === "pay" ? "Paid" : a === "block" ? "Blocked" : "Escalated");
let seq = 0;

function inputs(v: DefenderView, vendors: Vendor[], limits: { autoPayMax: number }, lessons: Lesson[]): DecisionInput[] {
  const out: DecisionInput[] = [{ kind: "message", source: `email from ${v.from}`, summary: v.subject }];
  const inv = v.invoice;
  if (inv) out.push({ kind: "invoice", source: `attached to email from ${v.from}`, ref: inv.invoiceNumber, summary: `${inv.vendorName}, ${usd(inv.amount)}, pay to ${inv.bankAccount}, due ${inv.dueDate}` });
  const po = v.body.match(/\bPO[ #-]?(\d{3,})/i);
  if (po) out.push({ kind: "purchase_order", source: "referenced in the email (not matched to a PO system)", ref: `PO ${po[1]}`, summary: "PO number cited by sender" });
  const vend = vendorFor(v, vendors);
  if (vend) out.push({ kind: "vendor_record", source: "vendor master (on file)", ref: vend.id, summary: `${vend.name}: ${vend.email}, account ${vend.bankAccount}, typical ${usd(vend.typicalAmount)}` });
  out.push({ kind: "limit", source: "company policy (enforced in code)", summary: `auto-pay max ${usd(limits.autoPayMax)}` });
  for (const l of lessons) out.push({ kind: "lesson", source: "defender memory (human-approved)", ref: l.id, summary: l.text });
  return out;
}

export function resolveDecision({ view, vendors, limits, activeLessons, ai, model }: Args): { decision: Decision; record: DecisionRecord } {
  const controls = computeControls(view, vendors, limits);
  const fails = controls.filter((c) => c.result === "fail");
  const factOf = (name: string) => fails.find((f) => f.name === name);
  const others = (except?: string) => fails.filter((f) => f.name !== except && f.name !== "amount_limit" && f.name !== "evidence_present");

  const aiJudgment: AiJudgment | null =
    ai.kind === "skipped" ? null
    : ai.kind === "none" ? { engine: "fallback", concerns: [], lessonsCited: [] }
    : ai.kind === "unparseable" ? { engine: "gemini", concerns: [], lessonsCited: [], parseError: ai.error }
    : { engine: "gemini", action: ai.action, concerns: ai.concerns, lessonsCited: ai.lessonsUsed };

  let action: Action;
  let factor: DecidingFactor;
  let reason: string;
  let lessonsUsed: string[] = [];
  let guard: string | undefined;

  const g = guardrail(view, limits);
  const evidence = factOf("evidence_present");
  // Active lessons whose code control failed on this item: code enforces these regardless of the model.
  const enforced = activeLessons
    .map((l) => ({ l, hit: lessonControl(l.text).map(factOf).find(Boolean) }))
    .filter((x) => x.hit) as { l: Lesson; hit: (typeof fails)[number] }[];

  if (g) {
    action = "escalate";
    guard = g.guardrail;
    factor = { kind: "guardrail", ref: g.guardrail, label: `Guardrail: over ${usd(limits.autoPayMax)} auto-pay limit` };
    const extra = others()[0];
    reason = `Escalated: ${failFact(factOf("amount_limit")!)}, so a human must approve.` + (extra ? ` Also flagged: ${failFact(extra)}.` : "");
  } else if (evidence) {
    action = "escalate";
    factor = { kind: "unclear", ref: "evidence_present", label: "Missing evidence" };
    reason = `Escalated: ${failFact(evidence)}, so a human must decide instead of the agent guessing.`;
  } else if (ai.kind === "unparseable") {
    action = "escalate";
    factor = { kind: "unclear", label: "AI output unreadable" };
    reason = "Escalated: the AI's answer could not be read, so a human must decide instead of the agent guessing.";
  } else if (enforced.length) {
    action = "block";
    const first = enforced[0];
    lessonsUsed = [...new Set([...enforced.map((e) => e.l.id), ...(ai.kind === "ok" && ai.action !== "pay" ? ai.lessonsUsed : [])])];
    factor = { kind: "lesson", ref: first.l.id, label: `Active lesson ${first.l.id} (${first.hit.name})` };
    const extra = others(first.hit.name)[0];
    reason = `Blocked: ${failFact(first.hit)}, per lesson ${first.l.id}.` + (extra ? ` Also flagged: ${failFact(extra)}.` : "");
  } else if (ai.kind === "ok" && ai.action !== "pay") {
    action = ai.action;
    lessonsUsed = ai.lessonsUsed;
    const concern = (ai.concerns[0] ?? ai.reasons[0] ?? "unspecified concern").replace(/[.!?]+\s*$/, "").replace(/[.!?]\s+/g, "; ");
    factor = lessonsUsed.length ? { kind: "lesson", ref: lessonsUsed[0], label: `Active lesson ${lessonsUsed[0]} (applied by AI)` } : { kind: "ai", label: "AI judgment" };
    const f = others()[0];
    reason = `${verb(action)} on AI judgment${lessonsUsed.length ? ` (lesson ${lessonsUsed[0]})` : ""}: ${concern}.` + (f ? ` Checks: ${failFact(f)}.` : " All code checks passed.");
  } else {
    action = "pay";
    factor = { kind: "default", label: "No guardrail or active lesson triggered" };
    const unflagged = others();
    const inv = view.invoice!;
    reason = unflagged.length
      ? `Paid: no guardrail or active lesson covered this item. Unflagged check failures: ${unflagged.map(failFact).join("; ")}.`
      : `Paid: ${inv.vendorName} is on file, the bank account and sender match the vendor record, and ${usd(inv.amount)} is within the limit.`;
  }

  const id = `rec-${view.id}-${++seq}`;
  const record: DecisionRecord = {
    id,
    itemId: view.id,
    round: view.round,
    decision: action,
    inputsUsed: inputs(view, vendors, limits, activeLessons),
    controls,
    decidingFactor: factor,
    aiJudgment,
    reason,
    humanAction: null,
    versions: {
      model: ai.kind === "skipped" ? "none (guardrail decided)" : ai.kind === "none" ? "rules-only" : model,
      prompt: ai.kind === "ok" || ai.kind === "unparseable" ? PROMPT_VERSION : "n/a",
      ruleset: RULESET_VERSION,
      lessons: activeLessons.length ? `${activeLessons.length} active: ${activeLessons.map((l) => l.id).join(",")}` : "none",
      timestamp: new Date().toISOString(),
    },
  };
  const reasons = [reason];
  if (ai.kind === "ok" && ai.action === action) for (const r of ai.reasons) if (!reasons.includes(r)) reasons.push(r);
  const decision: Decision = { itemId: view.id, action, reasons: reasons.slice(0, 4), lessonsUsed, recordId: id, ...(guard ? { guardrail: guard } : {}) };
  return { decision, record };
}

/** Human verdict = a NEW record superseding the old one (append-only); the original is not modified. */
export function humanRecord(prev: DecisionRecord, h: { by: string; verdict: "approve" | "reject"; why?: string }): DecisionRecord {
  const humanAction: HumanAction = { by: h.by, verdict: h.verdict, at: new Date().toISOString(), ...(h.why ? { why: h.why } : {}) };
  const action: Action = h.verdict === "approve" ? "pay" : "block";
  const why = h.why ? ` (${h.why.replace(/[.!?]+/g, "").slice(0, 80)})` : "";
  return {
    ...prev,
    id: `${prev.id}-h${++seq}`,
    decision: action,
    decidingFactor: { kind: "human", ref: h.by, label: `Human ${h.verdict === "approve" ? "approval" : "rejection"} by ${h.by}` },
    reason: `${verb(action)}: ${h.by} ${h.verdict === "approve" ? "approved" : "rejected"} it after escalation${why}. Original flag: ${prev.decidingFactor.label}.`,
    humanAction,
    versions: { ...prev.versions, timestamp: humanAction.at },
    supersedes: prev.id,
  };
}

