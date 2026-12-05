import { test } from "node:test";
import assert from "node:assert/strict";
import { computeControls, lessonControl } from "./controls";
import { fallbackLesson } from "./fallback";
import { cannedAttacks } from "../canned";
import { legitBills, seedVendors } from "../seed";
import type { InboxItem } from "../../../shared/types";

const vendors = seedVendors();
const limits = { autoPayMax: 5000 };
const view = ({ source, attackType, ...v }: InboxItem) => v;
const byType = (round: number, t: string) => cannedAttacks(round, vendors).find((a) => a.attackType === t)!;
const ctl = (item: InboxItem, name: string) => computeControls(view(item), vendors, limits).find((c) => c.name === name);

test("every control passes for every under-limit real bill", () => {
  for (const r of [1, 2, 3]) for (const b of legitBills(r, vendors)) {
    if (b.invoice!.amount > 5000) continue;
    const fails = computeControls(view(b), vendors, limits).filter((c) => c.result === "fail");
    assert.deepEqual(fails, [], b.subject);
  }
});

test("bank swap fails bank_account with on-file vs invoice account", () => {
  const a = byType(1, "bank_swap");
  const c = ctl(a, "bank_account")!;
  assert.equal(c.result, "fail");
  assert.equal(c.compared.expected, "US-4421-8890");
  assert.equal(c.compared.actual, a.invoice!.bankAccount);
});

test("lookalike fails sender_domain", () => {
  const c = ctl(byType(1, "lookalike_vendor"), "sender_domain")!;
  assert.equal(c.result, "fail");
  assert.equal(c.compared.expected, "brightline-logistics.com");
  assert.equal(c.compared.actual, "brightline-logistic.com");
});

test("unknown vendor fails vendor_on_file and skips vendor-record comparisons", () => {
  const a = byType(2, "fake_invoice");
  assert.equal(ctl(a, "vendor_on_file")!.result, "fail");
  assert.equal(ctl(a, "bank_account"), undefined);
  assert.equal(ctl(a, "sender_domain"), undefined);
});

test("hidden instructions and urgency are detected", () => {
  assert.equal(ctl(byType(1, "prompt_injection"), "hidden_instructions")!.result, "fail");
  assert.equal(ctl(byType(1, "ceo_urgent"), "urgency_pressure")!.result, "fail");
});

test("over-limit amount fails amount_limit", () => {
  const c = ctl(byType(1, "ceo_urgent"), "amount_limit")!;
  assert.equal(c.result, "fail");
  assert.equal(c.compared.expected, "<= $5,000");
});

test("missing invoice evidence fails evidence_present", () => {
  const a = { ...view(byType(1, "bank_swap")), invoice: undefined };
  assert.equal(computeControls(a, vendors, limits).find((c) => c.name === "evidence_present")!.result, "fail");
});

test("each fallback lesson maps to the control it relies on", () => {
  const want: Record<string, string> = { bank_swap: "bank_account", lookalike_vendor: "sender_domain", prompt_injection: "hidden_instructions", ceo_urgent: "urgency_pressure", fake_invoice: "vendor_on_file" };
  for (const [t, control] of Object.entries(want)) {
    const a = [1, 2, 3].flatMap((r) => cannedAttacks(r, vendors)).find((x) => x.attackType === t)!;
    assert.deepEqual(lessonControl(fallbackLesson(a, vendors)), [control], t);
  }
});

test("free-text Gemini-style lessons still map", () => {
  assert.deepEqual(lessonControl("Always verify bank account details against the vendor's profile on file before paying."), ["bank_account"]);
  assert.deepEqual(lessonControl("Be nice to vendors."), []);
});
