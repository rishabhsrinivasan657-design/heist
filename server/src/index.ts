import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../.env") });

const { default: express } = await import("express");
const { default: cors } = await import("cors");
const { Game, parseCheck } = await import("./engine");
const { createStore } = await import("./store");
const { geminiEnabled } = await import("./gemini");

const PORT = Number(process.env.PORT || 4001);
const store = await createStore();
const game = new Game(store);

const app = express();
app.use(cors());
app.use(express.json());

const str = (x: unknown, max = 120) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : undefined);
const verdictOf = (b: any): "approve" | "reject" | null => (b?.verdict === "approve" || b?.verdict === "reject" ? b.verdict : null);

app.get("/health", (_req, res) => {
  res.json({ ok: true, gemini: geminiEnabled(), store: store.kind, attackerUrl: process.env.ATTACKER_URL || "http://localhost:4002" });
});

app.get("/api/state", (_req, res) => {
  res.json(game.state);
});

app.get("/api/events", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
  const send = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  send({ type: "state", state: game.state });
  const unsub = game.subscribe(send);
  const ping = setInterval(() => res.write(": ping\n\n"), 15000);
  req.on("close", () => {
    clearInterval(ping);
    unsub();
  });
});

app.post("/api/rounds/start", (_req, res) => {
  const blocker = game.startBlocker();
  if (blocker === "game_over") return res.status(409).json({ error: "game_over", detail: `all ${game.state.maxRounds} rounds played; POST /api/reset to start over` });
  const started = game.startRound();
  if (!started) return res.status(409).json({ error: `round ${game.state.round} is ${game.state.status}` });
  res.json({ round: started.round });
});

app.post("/api/escalations/:itemId", (req, res) => {
  const v = verdictOf(req.body);
  if (!v) return res.status(400).json({ error: 'body must be {"verdict":"approve"|"reject"}' });
  const r = game.resolveEscalation(req.params.itemId, v, str(req.body?.by, 60) ?? "finance manager", str(req.body?.why));
  r.ok ? res.json(r) : res.status(r.status).json({ error: r.error });
});

app.post("/api/lessons/:lessonId", (req, res) => {
  const v = verdictOf(req.body);
  if (!v) return res.status(400).json({ error: 'body must be {"verdict":"approve"|"reject"}' });
  const r = game.resolveLesson(req.params.lessonId, v, str(req.body?.by, 60) ?? "finance manager");
  r.ok ? res.json(r) : res.status(r.status).json({ error: r.error });
});

app.post("/api/check", async (req, res, next) => {
  const p = parseCheck(req.body);
  if (!p.ok) return res.status(400).json({ error: p.error });
  try {
    res.json({ item: await game.check(p.input) });
  } catch (e) {
    next(e);
  }
});

app.post("/api/step-mode", (req, res) => {
  if (typeof req.body?.on !== "boolean") return res.status(400).json({ error: 'body must be {"on":true|false}' });
  game.setStepMode(req.body.on);
  res.json({ ok: true, stepMode: game.state.stepMode, awaitingNext: game.state.awaitingNext });
});

app.post("/api/next", (_req, res) => {
  if (!game.next()) return res.status(409).json({ error: "not waiting for next (no round running in step mode)" });
  res.json({ ok: true });
});

app.post("/api/reset", async (_req, res) => {
  await game.reset();
  res.json({ ok: true, state: game.state });
});

app.post("/api/demo/autoplay", (_req, res) => {
  if (game.busy) return res.status(409).json({ error: "a round is running" });
  void game.autoplay(3).catch((e) => console.error("[autoplay]", e));
  res.json({ ok: true });
});

app.use((err: any, _req: any, res: any, _next: any) => {
  console.error("[api]", err);
  res.status(500).json({ error: String(err?.message ?? err) });
});

process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", e));

app.listen(PORT, () => {
  console.log(`[heist-server] http://localhost:${PORT}  gemini=${geminiEnabled() ? "on" : "fallback"}  store=${store.kind}`);
});
