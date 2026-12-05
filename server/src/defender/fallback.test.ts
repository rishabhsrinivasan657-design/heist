import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackDecide, fallbackLesson } from "./fallback";
import { cannedAttacks } from "../canned";
import { legitBills, seedVendors } from "../seed";
import type { InboxItem, Lesson } from "../../../shared/types";

const vendors = seedVendors();
const view = ({ source, attackType, ...v }: InboxItem) => v;
const lesson = (id: string, text: string): Lesson => ({ id, text, learnedFrom: "x", round: 1, status: "active" });

const allAttacks = [1, 2, 3].flatMap((r) => cannedAttacks(r, vendors));
const underLimit = allAttacks.filter((a) => (a.invoice?.amount ?? 0) <= 5000);

test("canned attacks cover 3 rounds x 4, all marked as attacks", () => {
  assert.equal(allAttacks.length, 12);
  for (const a of allAttacks) { assert.equal(a.source, "attack"); assert.ok(a.attackType); }
});

test("with no lessons, the defender pays under-limit scams (round 1 gets fooled)", () => {
  const r1 = cannedAttacks(1, vendors).filter((a) => (a.invoice?.amount ?? 0) <= 5000);
  assert.ok(r1.length >= 3);
  for (const a of r1) assert.equal(fallbackDecide(view(a), vendors, []).action, "pay", a.attackType);
});

test("a lesson learned from a scam blocks that scam and reports the lesson as used", () => {
  for (const a of underLimit) {
    const l = lesson("L1", fallbackLesson(a, vendors));
    const d = fallbackDecide(view(a), vendors, [l]);
    assert.equal(d.action, "block", `${a.attackType}: ${a.subject}`);
    assert.deepEqual(d.lessonsUsed, ["L1"]);
  }
});

test("with every possible lesson active, real bills are never blocked", () => {
  const lessons = allAttacks.map((a, i) => lesson(`L${i}`, fallbackLesson(a, vendors)));
  for (const r of [1, 2, 3]) for (const b of legitBills(r, vendors)) {
    assert.equal(fallbackDecide(view(b), vendors, lessons).action, "pay", b.subject);
  }
});

test("lessons are short general sentences", () => {
  for (const a of allAttacks) {
    const t = fallbackLesson(a, vendors);
    assert.ok(t.length > 20 && t.length < 200, t);
  }
});
