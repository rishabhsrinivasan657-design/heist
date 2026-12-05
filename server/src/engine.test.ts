import { test, before } from "node:test";
import assert from "node:assert/strict";

// Deterministic, offline engine: no Gemini, attacker unreachable (canned), no pacing delay, no Mongo.
process.env.ITEM_DELAY_MS = "0";
process.env.ATTACKER_URL = "http://127.0.0.1:9";
process.env.GEMINI_API_KEY = "";
delete process.env.MONGODB_URI;

let Game: typeof import("./engine").Game;
let store: import("./store").Store;
before(async () => {
  ({ Game } = await import("./engine"));
  store = await (await import("./store")).createStore();
});

const waitFor = async (cond: () => boolean, ms = 3000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 5));
  }
};
const settle = () => new Promise((r) => setTimeout(r, 50));

test("step mode is on by default and not awaiting before a round", () => {
  const g = new Game(store);
  assert.equal(g.state.stepMode, true);
  assert.equal(g.state.awaitingNext, false);
  assert.equal(g.next(), false); // nothing to release
});

test("in step mode the engine waits for next() before each bill", async () => {
  const g = new Game(store);
  g.startRound();
  await waitFor(() => g.state.awaitingNext === true);
  await settle();
  assert.equal(g.state.items.length, 0, "must not process a bill before next()");

  assert.equal(g.next(), true);
  await waitFor(() => g.state.items.length === 1 && g.state.awaitingNext === true);
  await settle();
  assert.equal(g.state.items.length, 1, "exactly one bill per next()");

  for (let i = 1; i < 8; i++) {
    assert.equal(g.next(), true);
    await waitFor(() => g.state.items.length === i + 1);
  }
  await waitFor(() => g.state.status === "awaiting_human" || g.state.status === "round_complete");
  assert.equal(g.state.awaitingNext, false);
  assert.equal(g.next(), false);
  await g.reset();
});

test("turning step mode off releases a waiting round and runs the rest automatically", async () => {
  const g = new Game(store);
  g.startRound();
  await waitFor(() => g.state.awaitingNext === true);
  g.setStepMode(false);
  assert.equal(g.state.stepMode, false);
  await waitFor(() => g.state.items.length === 8);
  assert.equal(g.state.awaitingNext, false);
  await g.reset();
});

test("reset clears awaitingNext, keeps stepMode, and stops the waiting round", async () => {
  const g = new Game(store);
  g.startRound();
  await waitFor(() => g.state.awaitingNext === true);
  await g.reset();
  assert.equal(g.state.awaitingNext, false);
  assert.equal(g.state.stepMode, true);
  assert.equal(g.next(), false);
  await settle();
  assert.equal(g.state.items.length, 0);
  assert.equal(g.state.round, 0);

  g.setStepMode(false);
  await g.reset();
  assert.equal(g.state.stepMode, false, "reset keeps stepMode as is");
});

test("game ends after maxRounds (3): start refuses with game_over until reset", async () => {
  const g = new Game(store);
  assert.equal(g.state.maxRounds, 3);
  assert.equal(g.startBlocker(), null);
  g.state.round = 3;
  g.state.status = "round_complete";
  assert.equal(g.startBlocker(), "game_over");
  assert.equal(g.startRound(), null);
  assert.equal(g.state.round, 3, "no round 4");
  await g.reset();
  assert.equal(g.startBlocker(), null);
  assert.equal(g.state.maxRounds, 3);
});

test("a running round blocks start with busy", async () => {
  const g = new Game(store);
  g.startRound();
  assert.equal(g.startBlocker(), "busy");
  await g.reset();
});
