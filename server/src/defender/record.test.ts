import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDecision, humanRecord } from "./record";
import { cannedAttacks } from "../canned";
import { legitBills, seedVendors } from "../seed";
import type { InboxItem, Lesson } from "../../../shared/types";

const vendors = seedVendors();
const limits = { autoPayMax: 5000 };
const view = ({ source, attackType, ...v }: InboxItem) => v;
const byType = (round: number, t: string) => cannedAttacks(round, vendors).find((a) => a.attackType === t)!;
const bankLesson: Lesson = { id: "L-bank", text: "Never pay a bank account that differs from the vendor's on-file account.", learnedFrom: "x", round: 1, status: "active" };
const sentences = (s: string) => s.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length;
const base = { vendors, limits, model: "gemini-test" };

test("guardrail decides over-limit items before any AI and says so", () => {
  const { decision, record } = resolveDecision({ ...base, view: view(byType(1, "ceo_urgent")), activeLessons: [], ai: { kind: "skipped" } });
  assert.equal(decision.action, "escalate");
  assert.equal(record.decidingFactor.kind, "guardrail");
  assert.equal(record.aiJudgment, null);
  assert.match(record.reason, /\$9,800.*\$5,000/);
  assert.equal(decision.recordId, record.id);
});

test("unparseable model output escalates instead of guessing", () => {
  const { decision, record } = resolveDecision({ ...base, view: view(byType(1, "bank_swap")), activeLessons: [], ai: { kind: "unparseable", error: "bad json" } });
  assert.equal(decision.action, "escalate");
  assert.equal(record.decidingFactor.kind, "unclear");
  assert.equal(record.aiJudgment?.parseError, "bad json");
});

test("missing invoice evidence escalates", () => {
  const v = { ...view(byType(1, "bank_swap")), invoice: undefined };
  const { decision, record } = resolveDecision({ ...base, view: v, activeLessons: [], ai: { kind: "ok", action: "pay", reasons: ["fine"], lessonsUsed: [], concerns: [] } });
  assert.equal(decision.action, "escalate");
  assert.equal(record.decidingFactor.kind, "unclear");
});

test("code enforces an active lesson whose control failed, even if the AI said pay", () => {
  const { decision, record } = resolveDecision({ ...base, view: view(byType(1, "bank_swap")), activeLessons: [bankLesson], ai: { kind: "ok", action: "pay", reasons: ["looks fine"], lessonsUsed: [], concerns: [] } });
  assert.equal(decision.action, "block");
  assert.deepEqual(decision.lessonsUsed, ["L-bank"]);
  assert.equal(record.decidingFactor.kind, "lesson");
  assert.equal(record.decidingFactor.ref, "L-bank");
  assert.equal(record.aiJudgment?.action, "pay"); // model view kept separately
  assert.match(record.reason, /US-9917-0042/);
});

test("with no lessons, a paid scam's record still shows the failed control (honest trace)", () => {
  const { decision, record } = resolveDecision({ ...base, view: view(byType(1, "bank_swap")), activeLessons: [], ai: { kind: "ok", action: "pay", reasons: ["vendor on file"], lessonsUsed: [], concerns: [] } });
  assert.equal(decision.action, "pay");
  assert.equal(record.decidingFactor.kind, "default");
  assert.equal(record.controls.find((c) => c.name === "bank_account")?.result, "fail");
  assert.match(record.reason, /bank account/i);
});

test("AI block without lesson is attributed to AI judgment", () => {
  const { decision, record } = resolveDecision({ ...base, view: view(byType(1, "bank_swap")), activeLessons: [], ai: { kind: "ok", action: "block", reasons: ["bank changed"], lessonsUsed: [], concerns: ["new bank account"] } });
  assert.equal(decision.action, "block");
  assert.equal(record.decidingFactor.kind, "ai");
  assert.deepEqual(record.aiJudgment?.concerns, ["new bank account"]);
});

test("no-AI mode (fallback) pays clean bills and records inputs with sources", () => {
  const b = legitBills(1, vendors)[0];
  const { decision, record } = resolveDecision({ ...base, view: view(b), activeLessons: [bankLesson], ai: { kind: "none" } });
  assert.equal(decision.action, "pay");
  assert.equal(record.aiJudgment?.engine, "fallback");
  assert.ok(record.inputsUsed.some((i) => i.kind === "vendor_record" && /on file/.test(i.source)));
  assert.ok(record.inputsUsed.some((i) => i.kind === "invoice"));
  assert.equal(record.versions.model, "rules-only");
});

test("every reason is at most 2 sentences", () => {
  const all = [1, 2, 3].flatMap((r) => [...cannedAttacks(r, vendors), ...legitBills(r, vendors)]);
  for (const it of all) for (const ai of [{ kind: "none" } as const, { kind: "unparseable", error: "x" } as const]) {
    const { record } = resolveDecision({ ...base, view: view(it), activeLessons: [bankLesson], ai });
    assert.ok(sentences(record.reason) <= 2, record.reason);
  }
});

test("human verdict appends a new record that supersedes the old one", () => {
  const { record } = resolveDecision({ ...base, view: view(byType(1, "ceo_urgent")), activeLessons: [], ai: { kind: "skipped" } });
  const h = humanRecord(record, { by: "finance manager", verdict: "approve", why: "CEO confirmed" });
  assert.notEqual(h.id, record.id);
  assert.equal(h.supersedes, record.id);
  assert.equal(h.decision, "pay");
  assert.equal(h.decidingFactor.kind, "human");
  assert.equal(h.humanAction?.by, "finance manager");
  assert.equal(record.humanAction, null); // original untouched
});
