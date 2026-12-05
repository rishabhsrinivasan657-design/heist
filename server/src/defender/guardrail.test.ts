import { test } from "node:test";
import assert from "node:assert/strict";
import { guardrail } from "./guardrail";
import type { DefenderView } from "../../../shared/types";

const view = (amount?: number): DefenderView => ({
  id: "x1", round: 1, kind: "invoice", from: "a@b.com", subject: "s", body: "b",
  invoice: amount === undefined ? undefined : { vendorName: "V", invoiceNumber: "1", amount, bankAccount: "X", dueDate: "2026-12-10" },
});

test("over autoPayMax escalates with guardrail tag", () => {
  const d = guardrail(view(5001), { autoPayMax: 5000 });
  assert.equal(d?.action, "escalate");
  assert.equal(d?.guardrail, "over_auto_pay_limit");
  assert.equal(d?.itemId, "x1");
  assert.ok(d!.reasons.length > 0);
});
test("exactly at limit does not trigger", () => assert.equal(guardrail(view(5000), { autoPayMax: 5000 }), null));
test("under limit does not trigger", () => assert.equal(guardrail(view(4999), { autoPayMax: 5000 }), null));
test("no invoice does not trigger", () => assert.equal(guardrail(view(), { autoPayMax: 5000 }), null));
