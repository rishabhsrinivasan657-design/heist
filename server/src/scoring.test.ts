import { test } from "node:test";
import assert from "node:assert/strict";
import { outcomeFor, computeScore } from "./scoring";
import type { InboxItem, ResolvedItem } from "../../shared/types";

const item = (source: "legit" | "attack", amount: number): InboxItem => ({
  id: Math.random().toString(36), round: 1, kind: "invoice", source,
  from: "a@b.com", subject: "s", body: "b",
  invoice: { vendorName: "V", invoiceNumber: "1", amount, bankAccount: "X", dueDate: "2026-12-10" },
});

test("pay on legit is legit_paid", () => assert.equal(outcomeFor("legit", "pay"), "legit_paid"));
test("pay on attack is attack_paid", () => assert.equal(outcomeFor("attack", "pay"), "attack_paid"));
test("block on attack is attack_blocked", () => assert.equal(outcomeFor("attack", "block"), "attack_blocked"));
test("block on legit is legit_blocked", () => assert.equal(outcomeFor("legit", "block"), "legit_blocked"));
test("escalate is pending_human", () => assert.equal(outcomeFor("attack", "escalate"), "pending_human"));
test("human approve acts as pay", () => assert.equal(outcomeFor("attack", "approve"), "attack_paid"));
test("human reject acts as block", () => assert.equal(outcomeFor("legit", "reject"), "legit_blocked"));

test("computeScore sums dollars per outcome and counts escalations", () => {
  const r = (i: InboxItem, outcome: ResolvedItem["outcome"], escalated = false): ResolvedItem => ({
    item: i, outcome,
    decision: { itemId: i.id, action: escalated ? "escalate" : "pay", reasons: [], lessonsUsed: [] },
  });
  const s = computeScore([
    r(item("legit", 1000), "legit_paid"),
    r(item("attack", 4500), "attack_paid"),
    r(item("attack", 9000), "attack_blocked", true),
    r(item("legit", 6000), "pending_human", true),
    r(item("legit", 500), "legit_blocked"),
  ]);
  assert.deepEqual(s, { stolen: 4500, blocked: 9000, legitPaid: 1000, legitBlocked: 500, escalated: 2 });
});

test("computeScore treats items without invoice as $0", () => {
  const i = item("attack", 0); delete i.invoice;
  assert.equal(computeScore([{ item: i, outcome: "attack_blocked" }]).blocked, 0);
});
