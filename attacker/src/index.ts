import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";
config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env") });

import express from "express";
import cors from "cors";
import { normalizeRequest } from "./validate.ts";
import { generateAttacks } from "./attacker.ts";
import { makeGeminiLLM } from "./gemini.ts";

const PORT = Number(process.env.ATTACKER_PORT || 4002);
const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const llm = makeGeminiLLM(process.env.GEMINI_API_KEY, model);

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "heist-attacker", mode: llm ? "gemini" : "canned", model: llm ? model : null });
});

app.post("/attacks", async (req, res) => {
  const t0 = Date.now();
  const areq = normalizeRequest(req.body);
  const out = await generateAttacks(areq, llm);
  const total = out.attacks.reduce((s, a) => s + (a.invoice?.amount ?? 0), 0);
  console.log(`[attacker] round ${areq.round}: ${out.attacks.length} attacks ($${total.toLocaleString()}) via ${out.source} in ${Date.now() - t0}ms`);
  console.log(`[attacker] strategy: ${out.strategy}`);
  res.json(out);
});

// Malformed JSON bodies etc.: answer with JSON, never crash.
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.warn(`[attacker] bad request: ${err.message}`);
  res.status(400).json({ error: err.message });
});

app.listen(PORT, () => console.log(`[attacker] listening on :${PORT} (${llm ? `gemini ${model}` : "canned, no GEMINI_API_KEY"})`));
