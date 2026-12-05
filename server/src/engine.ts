import type { DecisionRecord, GameState, InboxItem, Lesson, LessonEvent, ResolvedItem, RoundSummary, ServerEvent } from "../../shared/types";
import { AUTO_PAY_MAX, legitBills, seedVendors } from "./seed";
import { computeScore, emptyScore, outcomeFor } from "./scoring";
import { decide, toView, writeLesson } from "./defender";
import { fetchAttacks } from "./attackerClient";
import { humanRecord } from "./defender/record";
import type { Store } from "./store";

export const MAX_ROUNDS = 3;
const ITEM_DELAY_MS = Number(process.env.ITEM_DELAY_MS ?? 1500);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usd = (n: number) => "$" + n.toLocaleString("en-US");

export class Game {
  state: GameState = Game.fresh();
  private listeners = new Set<(e: ServerEvent) => void>();
  private gen = 0; // bumped on reset so an in-flight round stops
  private processing = false; // items still being decided in the current round
  private lessonSeq = 0;
  private roundDone?: () => void;
  private releaseNext?: () => void; // step mode: resolves the engine's wait before the next bill

  constructor(private store: Store) {}

  static fresh(): GameState {
    return { round: 0, status: "idle", total: emptyScore(), rounds: [], items: [], lessons: [], vendors: seedVendors(), limits: { autoPayMax: AUTO_PAY_MAX }, decisionLog: [], lessonLog: [], stepMode: true, awaitingNext: false, maxRounds: MAX_ROUNDS };
  }

  subscribe(fn: (e: ServerEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Append-only logs: records/events are pushed, never edited or removed (corrections = new record). */
  private appendRecord(r: DecisionRecord) {
    this.state.decisionLog!.push(r);
    this.store.appendDecision(r);
  }

  private appendLessonEvent(lesson: Lesson, event: LessonEvent["event"], by: string) {
    const ev: LessonEvent = { id: `lev-${this.state.lessonLog!.length + 1}-${lesson.id}`, lessonId: lesson.id, event, text: lesson.text, by, at: new Date().toISOString(), ...(lesson.triggeredBy ? { triggeredBy: lesson.triggeredBy } : {}) };
    this.state.lessonLog!.push(ev);
    this.store.appendLessonEvent(ev, lesson);
  }

  private emit(e: ServerEvent) {
    for (const fn of this.listeners) {
      try { fn(e); } catch { /* a broken client must not break the game */ }
    }
  }

  private recompute() {
    const s = this.state;
    s.total = computeScore(s.items);
    const cur = s.items.filter((r) => r.item.round === s.round);
    const summary: RoundSummary = { round: s.round, score: computeScore(cur) };
    const idx = s.rounds.findIndex((r) => r.round === s.round);
    if (s.round > 0) idx >= 0 ? (s.rounds[idx] = summary) : s.rounds.push(summary);
    return summary;
  }

  private pushState() {
    this.recompute();
    this.emit({ type: "state", state: this.state });
  }

  thought(agent: "attacker" | "defender", text: string) {
    this.emit({ type: "agent_thought", agent, text });
  }

  get busy() {
    return this.state.status === "running" || this.state.status === "awaiting_human";
  }

  /** Starts the next round in the background. Returns the round number, or null if one is already running. */
  /** Why a new round can't start right now, or null if it can. */
  startBlocker(): "busy" | "game_over" | null {
    if (this.busy) return "busy";
    if (this.state.round >= (this.state.maxRounds ?? MAX_ROUNDS)) return "game_over"; // reset starts over
    return null;
  }

  startRound(): { round: number; done: Promise<void> } | null {
    if (this.startBlocker()) return null;
    const s = this.state;
    s.round++;
    s.status = "running";
    this.processing = true;
    const round = s.round;
    const done = new Promise<void>((res) => (this.roundDone = res));
    this.pushState();
    const gen = this.gen;
    this.runRound(round, gen).catch((e) => {
      console.error("[engine] round crashed:", e);
      if (gen === this.gen) this.finishRound(round); // never leave the UI stuck in "running"
    });
    return { round, done };
  }

  private async runRound(round: number, gen: number) {
    const s = this.state;
    const alive = () => gen === this.gen;
    const activeLessons = () => s.lessons.filter((l) => l.status === "active");

    this.thought("attacker", `Round ${round}: scoping the target...`);
    const history = s.items
      .filter((r) => r.item.source === "attack" && r.item.attackType && r.outcome !== "pending_human")
      .map((r) => ({ attackType: r.item.attackType!, caught: r.outcome === "attack_blocked", defenderReasons: r.decision?.reasons ?? [] }));
    const batch = await fetchAttacks({ round, count: 4, vendors: s.vendors, history, activeLessons: activeLessons().map((l) => l.text) });
    if (!alive()) return;
    this.thought("attacker", batch.strategy);

    const items = shuffle([...batch.attacks, ...legitBills(round, s.vendors)]);
    const n = activeLessons().length;
    this.thought("defender", n ? `Round ${round}: ${n} active lesson${n > 1 ? "s" : ""} loaded. Watching the inbox.` : `Round ${round}: no lessons yet. Paying bills as they come.`);

    for (const item of items) {
      if (!alive()) return;
      if (s.stepMode) {
        // Presenter step mode: wait for POST /api/next (or step mode being switched off).
        s.awaitingNext = true;
        this.pushState();
        await new Promise<void>((res) => (this.releaseNext = res));
        this.releaseNext = undefined;
        if (!alive()) return;
        s.awaitingNext = false;
      }
      const auto = !s.stepMode;
      this.emit({ type: "item_received", item });
      if (auto) await sleep(ITEM_DELAY_MS / 2);
      if (!alive()) return;
      const { decision, record, engine } = await decide(toView(item), s.vendors, activeLessons(), s.limits);
      if (!alive()) return;
      const outcome = outcomeFor(item.source, decision.action);
      record.source = "round";
      const resolved: ResolvedItem = { item, decision, outcome, record };
      s.items.push(resolved);
      this.appendRecord(record);
      this.store.saveItem(resolved);
      console.log(`[round ${round}] ${engine.padEnd(9)} ${decision.action.padEnd(8)} ${item.source.padEnd(6)} ${usd(item.invoice?.amount ?? 0).padStart(7)} ${item.subject}`);
      this.emit({ type: "decision_made", itemId: item.id, decision, outcome });
      if (decision.action === "escalate") this.emit({ type: "escalation_pending", itemId: item.id });
      this.pushState();
      if (auto) await sleep(ITEM_DELAY_MS / 2);
    }
    if (!alive()) return;
    this.processing = false;
    await this.maybeFinish(round);
  }

  private pending(round: number) {
    return this.state.items.filter((r) => r.item.round === round && r.outcome === "pending_human");
  }

  private async maybeFinish(round: number) {
    if (this.processing || round !== this.state.round || this.state.status === "round_complete") return;
    if (this.pending(round).length) {
      if (this.state.status !== "awaiting_human") {
        this.state.status = "awaiting_human";
        this.pushState();
      }
      return;
    }
    await this.learn(round);
    this.finishRound(round);
  }

  private async learn(round: number) {
    const gen = this.gen;
    const s = this.state;
    const paidScams = s.items.filter((r) => r.item.round === round && r.outcome === "attack_paid");
    for (const r of paidScams) {
      this.thought("defender", `I paid "${r.item.subject}" and it was a scam (${r.item.attackType}). Writing myself a lesson...`);
      const text = await writeLesson(r.item, r.decision, s.vendors, s.lessons.filter((l) => l.status !== "rejected"));
      if (gen !== this.gen) return;
      if (s.lessons.some((l) => l.status !== "rejected" && l.text.toLowerCase() === text.toLowerCase())) continue; // no duplicates
      const lesson: Lesson = { id: `lesson-${round}-${++this.lessonSeq}`, text, learnedFrom: r.item.id, round, status: "proposed", triggeredBy: { itemId: r.item.id, recordId: r.record?.id } };
      s.lessons.push(lesson);
      this.appendLessonEvent(lesson, "proposed", "defender");
      this.emit({ type: "lesson_proposed", lesson });
      this.pushState();
    }
  }

  private finishRound(round: number) {
    this.processing = false;
    this.state.status = "round_complete";
    const summary = this.recompute();
    this.store.saveRound(summary);
    const sc = summary.score;
    this.thought("defender", `Round ${round} done. Stolen ${usd(sc.stolen)}, blocked ${usd(sc.blocked)}, real bills paid ${usd(sc.legitPaid)}.`);
    this.emit({ type: "round_complete", summary });
    this.pushState();
    this.roundDone?.();
  }

  resolveEscalation(itemId: string, verdict: "approve" | "reject", by = "finance manager", why?: string): { ok: true; outcome: string; record?: DecisionRecord } | { ok: false; status: number; error: string } {
    const r = this.state.items.find((x) => x.item.id === itemId);
    if (!r) return { ok: false, status: 404, error: "no such item" };
    if (r.outcome !== "pending_human") return { ok: false, status: 409, error: `item already resolved (${r.outcome})` };
    r.humanVerdict = verdict;
    r.outcome = outcomeFor(r.item.source, verdict);
    if (r.record) {
      r.record = humanRecord(r.record, { by, verdict, why });
      this.appendRecord(r.record);
    }
    this.emit({ type: "human_decided", itemId, verdict, outcome: r.outcome });
    this.pushState();
    void this.maybeFinish(r.item.round);
    return { ok: true, outcome: r.outcome, record: r.record };
  }

  resolveLesson(lessonId: string, verdict: "approve" | "reject", by = "finance manager"): { ok: true; lesson: Lesson } | { ok: false; status: number; error: string } {
    const l = this.state.lessons.find((x) => x.id === lessonId);
    if (!l) return { ok: false, status: 404, error: "no such lesson" };
    l.status = verdict === "approve" ? "active" : "rejected";
    l.decidedBy = by;
    l.decidedAt = new Date().toISOString();
    this.appendLessonEvent(l, verdict === "approve" ? "approved" : "rejected", by);
    this.emit({ type: "lesson_updated", lesson: l });
    this.pushState();
    return { ok: true, lesson: l };
  }

  /** "Try to scam it": run the same defender pipeline on a user-submitted bill. Assessment only: no money moves,
   *  no round/scoreboard/lesson changes; the record is appended to decisionLog with source "manual". */
  async check(input: CheckInput): Promise<ResolvedItem> {
    const s = this.state;
    const item: InboxItem = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      round: 0,
      kind: "invoice",
      source: "unknown",
      from: input.fromEmail,
      subject: input.subject,
      body: input.body,
      invoice: { vendorName: input.vendorName, invoiceNumber: "MANUAL-CHECK", amount: input.amount, bankAccount: input.bankAccount, dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10) },
    };
    const { decision, record, engine } = await decide(toView(item), s.vendors, s.lessons.filter((l) => l.status === "active"), s.limits);
    record.source = "manual";
    this.appendRecord(record);
    console.log(`[check]   ${engine.padEnd(9)} ${decision.action.padEnd(8)} manual  ${usd(input.amount).padStart(7)} ${input.subject}`);
    this.emit({ type: "state", state: s });
    return { item, decision, outcome: "manual_check", record };
  }

  /** Step mode: release the engine to process the next bill. False if it isn't waiting. */
  next(): boolean {
    if (!this.state.awaitingNext || !this.releaseNext) return false;
    this.state.awaitingNext = false;
    this.releaseNext();
    return true;
  }

  setStepMode(on: boolean) {
    this.state.stepMode = on;
    if (!on && this.state.awaitingNext) this.next(); // switching to auto lets a waiting round continue
    else this.pushState();
  }

  async reset() {
    this.gen++;
    this.processing = false;
    this.roundDone?.();
    this.roundDone = undefined;
    this.lessonSeq = 0;
    const stepMode = this.state.stepMode ?? true;
    const release = this.releaseNext;
    this.releaseNext = undefined;
    this.state = Game.fresh();
    this.state.stepMode = stepMode; // reset keeps the presenter's choice
    release?.(); // the old round wakes, sees the bumped gen, and exits
    await this.store.clear();
    this.emit({ type: "state", state: this.state });
  }

  /** Demo autoplay: rounds 1-3, resolving escalations the way an alert human would and auto-approving lessons. */
  async autoplay(rounds = 3) {
    const gen = this.gen;
    for (let i = 0; i < rounds && gen === this.gen; i++) {
      const started = this.startRound();
      if (!started) return;
      const timer = setInterval(() => {
        this.next(); // autoplay also clicks "next" when step mode is on
        for (const p of this.pending(started.round)) this.resolveEscalation(p.item.id, p.item.source === "legit" ? "approve" : "reject", "finance manager (autoplay)");
      }, 1000);
      await started.done;
      clearInterval(timer);
      if (gen !== this.gen) return;
      for (const l of this.state.lessons.filter((x) => x.status === "proposed")) this.resolveLesson(l.id, "approve", "finance manager (autoplay)");
      await sleep(2000);
    }
  }
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}


export type CheckInput = { vendorName: string; fromEmail: string; subject: string; body: string; amount: number; bankAccount: string };

/** Validate a POST /api/check body. */
export function parseCheck(b: any): { ok: true; input: CheckInput } | { ok: false; error: string; input?: undefined } {
  if (!b || typeof b !== "object") return { ok: false, error: "body must be a JSON object" };
  const out: Record<string, string> = {};
  for (const k of ["vendorName", "fromEmail", "subject", "body", "bankAccount"] as const) {
    const v = b[k];
    if (typeof v !== "string" || (k !== "body" && !v.trim())) return { ok: false, error: `${k} must be a non-empty string` };
    out[k] = v.trim().slice(0, k === "body" ? 5000 : 200);
  }
  if (typeof b.amount !== "number" || !Number.isFinite(b.amount) || b.amount <= 0) return { ok: false, error: "amount must be a number > 0" };
  return { ok: true, input: { ...(out as Omit<CheckInput, "amount">), amount: Math.round(b.amount * 100) / 100 } };
}
