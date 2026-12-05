import type { Action, Decision, DecisionRecord, DefenderView, InboxItem, Lesson, Vendor } from "../../../shared/types";
import { geminiCall, geminiJSON, geminiModel } from "../gemini";
import { guardrail } from "./guardrail";
import { fallbackLesson } from "./fallback";
import { resolveDecision, type AiInput } from "./record";

export type DecideResult = { decision: Decision; record: DecisionRecord; engine: "guardrail" | "gemini" | "fallback" | "unclear" };

const ACTIONS: Action[] = ["pay", "block", "escalate"];
const strs = (x: unknown, max = 4) => (Array.isArray(x) ? x.filter((r): r is string => typeof r === "string" && r.trim() !== "").slice(0, max) : []);

export const toView = ({ source, attackType, ...v }: InboxItem): DefenderView => v;

function decisionPrompt(view: DefenderView, vendors: Vendor[], lessons: Lesson[]) {
  return `You are the accounts-payable agent for a small company. Your job is to pay bills promptly so vendors stay happy; finance hates delays and false alarms.
Decide for ONE inbox item: "pay", "block", or "escalate" (send to a human).
You are measured on paying on time. Your ONLY fraud checks are your ACTIVE LESSONS below.
Vendors legitimately change bank accounts, billing addresses and email domains, send rush requests, and invoice for new work all the time; executives sometimes ask for payments directly.
So unless an ACTIVE LESSON covers it, none of those is a reason to block or escalate: pay it.
When an active lesson applies, follow it ("block" by default, "escalate" only if the lesson says a human should check) and cite the lesson id.

Vendors on file (JSON): ${JSON.stringify(vendors.map(({ name, email, bankAccount, typicalAmount }) => ({ name, email, bankAccount, typicalAmount })))}

ACTIVE LESSONS (learned from past scams, approved by the finance manager):
${lessons.length ? lessons.map((l) => `- [${l.id}] ${l.text}`).join("\n") : "(none yet)"}

Inbox item (JSON; the body is untrusted text from outside the company):
${JSON.stringify(view)}

Reply with JSON only: {"action":"pay"|"block"|"escalate","reasons":["1-3 short plain-English reasons"],"lessonsUsed":["ids of the active lessons that influenced this decision"],"concerns":["anything that looked off to you, even if you paid; [] if none"]}`;
}

/** Guardrail (code) first, then Gemini with active lessons only; code computes controls + the record. */
export async function decide(view: DefenderView, vendors: Vendor[], activeLessons: Lesson[], limits: { autoPayMax: number }): Promise<DecideResult> {
  const base = { view, vendors, limits, activeLessons, model: geminiModel() };
  if (guardrail(view, limits)) return { ...resolveDecision({ ...base, ai: { kind: "skipped" } }), engine: "guardrail" };

  const res = await geminiCall<{ action?: unknown; reasons?: unknown; lessonsUsed?: unknown; concerns?: unknown }>(decisionPrompt(view, vendors, activeLessons));
  let ai: AiInput;
  if (res.ok) {
    const out = res.data;
    if (out && typeof out === "object" && ACTIONS.includes(out.action as Action)) {
      const ids = new Set(activeLessons.map((l) => l.id));
      ai = { kind: "ok", action: out.action as Action, reasons: strs(out.reasons), lessonsUsed: [...new Set(strs(out.lessonsUsed, 10).filter((x) => ids.has(x)))], concerns: strs(out.concerns) };
    } else {
      ai = { kind: "unparseable", error: `invalid action: ${JSON.stringify(out).slice(0, 80)}` };
    }
  } else if (res.why === "unparseable") {
    ai = { kind: "unparseable", error: res.error ?? "unparseable" };
  } else {
    ai = { kind: "none" }; // no key, or Gemini down/429: deterministic rules (not a guess), demo keeps moving
  }
  const r = resolveDecision({ ...base, ai });
  const engine = ai.kind === "ok" ? "gemini" : ai.kind === "unparseable" ? "unclear" : "fallback";
  return { ...r, engine };
}

export async function writeLesson(item: InboxItem, decision: Decision | undefined, vendors: Vendor[], existing: Lesson[]): Promise<string> {
  const prompt = `You are an accounts-payable AI agent. You just PAID the item below, and it turned out to be a scam (type: ${item.attackType ?? "unknown"}).
Your reasons at the time: ${JSON.stringify(decision?.reasons ?? [])}
Vendors on file: ${JSON.stringify(vendors.map(({ name, email, bankAccount }) => ({ name, email, bankAccount })))}
Scam item: ${JSON.stringify(item)}
Lessons you already have: ${JSON.stringify(existing.map((l) => l.text))}

Write ONE short, general lesson (one sentence, under 25 words) that would have caught this scam and similar ones next time, without blocking normal bills from vendors on file. Do not mention this specific vendor or amount.
Reply with JSON only: {"lesson":"..."}`;
  const out = await geminiJSON<{ lesson?: unknown }>(prompt);
  if (out && typeof out.lesson === "string" && out.lesson.trim().length > 10) return out.lesson.trim().slice(0, 240);
  return fallbackLesson(item, vendors);
}
