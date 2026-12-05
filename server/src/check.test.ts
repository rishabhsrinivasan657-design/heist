import { test, before } from "node:test";
import assert from "node:assert/strict";

process.env.ITEM_DELAY_MS = "0";
process.env.ATTACKER_URL = "http://127.0.0.1:9";
process.env.GEMINI_API_KEY = "";
delete process.env.MONGODB_URI;

let Game: typeof import("./engine").Game;
let parseCheck: typeof import("./engine").parseCheck;
let store: import("./store").Store;
before(async () => {
  ({ Game, parseCheck } = await import("./engine"));
  store = await (await import("./store")).createStore();
});

const bill = (over: Record<string, unknown> = {}) => ({
  vendorName: "acme supply", fromEmail: "billing@acme-supply.com", subject: "Invoice ACM-9", body: "Please pay invoice ACM-9.", amount: 3100, bankAccount: "US-4421-8890", ...over,
});

test("parseCheck rejects missing or invalid fields", () => {
  assert.equal(parseCheck(bill()).ok, true);
  assert.equal(parseCheck(bill({ amount: 0 })).ok, false);
  assert.equal(parseCheck(bill({ amount: "12" })).ok, false);
  assert.equal(parseCheck(bill({ fromEmail: "" })).ok, false);
  assert.equal(parseCheck({}).ok, false);
});

test("unknown vendor fails vendor_on_file; nothing touches rounds or the scoreboard", async () => {
  const g = new Game(store);
  const before = JSON.stringify({ items: g.state.items, total: g.state.total, rounds: g.state.rounds, lessons: g.state.lessons });
  const r = await g.check(parseCheck(bill({ vendorName: "Nimbus Analytics", fromEmail: "ap@nimbus.co" })).input!);
  assert.equal(r.record!.controls.find((c) => c.name === "vendor_on_file")?.result, "fail");
  assert.equal(r.item.source, "unknown");
  assert.equal(r.outcome, "manual_check");
  assert.equal(r.record!.source, "manual");
  assert.equal(JSON.stringify({ items: g.state.items, total: g.state.total, rounds: g.state.rounds, lessons: g.state.lessons }), before);
  assert.equal(g.state.decisionLog!.length, 1);
  assert.equal(g.state.decisionLog![0].source, "manual");
});

test("bank mismatch is blocked by an active bank lesson", async () => {
  const g = new Game(store);
  g.state.lessons.push({ id: "L-bank", text: "Never pay a bank account that differs from the vendor's on-file account.", learnedFrom: "x", round: 1, status: "active" });
  const r = await g.check(parseCheck(bill({ bankAccount: "US-0000-1111" })).input!);
  assert.equal(r.decision!.action, "block");
  assert.equal(r.record!.decidingFactor.kind, "lesson");
  assert.equal(r.record!.decidingFactor.ref, "L-bank");
});

test("over the auto-pay limit escalates (would ask a human)", async () => {
  const g = new Game(store);
  const r = await g.check(parseCheck(bill({ amount: 12000 })).input!);
  assert.equal(r.decision!.action, "escalate");
  assert.equal(r.record!.decidingFactor.kind, "guardrail");
});
