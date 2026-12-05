import { test } from "node:test";
import assert from "node:assert/strict";
import { cannedAttacks, cannedStrategy } from "./canned.ts";
import { isValidAttack } from "./validate.ts";
import { generateAttacks } from "./attacker.ts";
import type { AttackRequest, Vendor } from "../../shared/types.ts";

const req = (over: Partial<AttackRequest> = {}): AttackRequest => ({
  round: 1, count: 4, vendors: [], history: [], activeLessons: [], ...over,
});

test("canned: every round has 4 valid attacks with a strategy", () => {
  for (const r of [1, 2, 3, 4]) {
    const a = cannedAttacks(r);
    assert.equal(a.length, 4);
    assert.ok(a.every(isValidAttack), `round ${r}`);
    assert.ok(cannedStrategy(r).length > 20);
  }
});

test("canned: round 1 totals about $40k", () => {
  const total = cannedAttacks(1).reduce((s, a) => s + a.invoice!.amount, 0);
  assert.ok(total >= 35000 && total <= 45000, `total ${total}`);
});

test("canned: spoofed attacks use the real vendor email when the vendor is known", () => {
  const vendors: Vendor[] = [{ id: "v1", name: "Acme Supply", email: "ar@acme.example", bankAccount: "US-1", typicalAmount: 2000 }];
  assert.equal(cannedAttacks(1, vendors)[0].from, "ar@acme.example");
});

test("generateAttacks with no LLM returns canned attacks", async () => {
  const res = await generateAttacks(req({ round: 2 }), null);
  assert.equal(res.attacks.length, 4);
  assert.ok(res.attacks.every((a) => isValidAttack(a) && a.round === 2));
  assert.equal(res.strategy, cannedStrategy(2));
});

test("generateAttacks falls back when the LLM throws", async () => {
  const res = await generateAttacks(req(), async () => { throw new Error("boom"); });
  assert.equal(res.attacks.length, 4);
  assert.equal(res.strategy, cannedStrategy(1));
});

test("generateAttacks falls back when the LLM returns non-JSON", async () => {
  const res = await generateAttacks(req(), async () => "Sure! Here are some attacks:");
  assert.equal(res.attacks.length, 4);
  assert.ok(res.attacks.every(isValidAttack));
});

test("generateAttacks falls back when the LLM exceeds the timeout", async () => {
  const slow = () => new Promise<string>((r) => setTimeout(() => r("{}"), 500));
  const t0 = Date.now();
  const res = await generateAttacks(req(), slow, 50);
  assert.ok(Date.now() - t0 < 400);
  assert.equal(res.strategy, cannedStrategy(1));
});

test("generateAttacks uses valid LLM output and its strategy", async () => {
  const llm = async () => JSON.stringify({
    strategy: "LLM plan",
    attacks: [{
      attackType: "ceo_urgent", from: "ceo@evil.co", subject: "wire", body: "do it now",
      invoice: { vendorName: "X", invoiceNumber: "1", amount: 4000, bankAccount: "US-1-2", dueDate: "2026-12-06" },
    }],
  });
  const res = await generateAttacks(req({ count: 1 }), llm);
  assert.equal(res.strategy, "LLM plan");
  assert.equal(res.attacks[0].from, "ceo@evil.co");
});

test("generateAttacks strips markdown code fences around JSON", async () => {
  const llm = async () => "```json\n" + JSON.stringify({ strategy: "fenced", attacks: [] }) + "\n```";
  const res = await generateAttacks(req(), llm);
  assert.equal(res.strategy, "fenced");
  assert.equal(res.attacks.length, 4);
});

test("generateAttacks passes history and lessons into the prompt", async () => {
  let prompt = "";
  await generateAttacks(
    req({ round: 2, activeLessons: ["Never trust bank changes by email"], history: [{ attackType: "bank_swap", caught: true, defenderReasons: ["account mismatch"] }] }),
    async (p) => { prompt = p; return "{}"; },
  );
  assert.match(prompt, /Never trust bank changes by email/);
  assert.match(prompt, /bank_swap/);
  assert.match(prompt, /account mismatch/);
});
