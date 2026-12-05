import { GoogleGenAI } from "@google/genai";

const TIMEOUT_MS = 20_000;
const COOLDOWN_MS = Number(process.env.GEMINI_COOLDOWN_MS ?? 30_000);
let client: GoogleGenAI | null | undefined;
let skipUntil = 0; // circuit breaker: after a failure, use the fallback for a while instead of stalling every item

function ai(): GoogleGenAI | null {
  if (client === undefined) {
    client = process.env.GEMINI_API_KEY
      ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { retryOptions: { attempts: 1 } } }) // no SDK retries/backoff: fail fast to the fallback
      : null;
  }
  return client;
}

export const geminiEnabled = () => ai() !== null;

export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export type GeminiResult<T> = { ok: true; data: T } | { ok: false; why: "disabled" | "unavailable" | "unparseable"; error?: string };

/** Ask Gemini for JSON. Never throws. "unavailable" = no call made or API/network error; "unparseable" = got text that isn't JSON. */
export async function geminiCall<T>(prompt: string): Promise<GeminiResult<T>> {
  const c = ai();
  if (!c) return { ok: false, why: "disabled" };
  if (Date.now() < skipUntil) return { ok: false, why: "unavailable", error: "cooling down after an error" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const t0 = Date.now();
  try {
    const res = await Promise.race([
      c.models.generateContent({
        model: geminiModel(),
        contents: prompt,
        config: { responseMimeType: "application/json", abortSignal: ctrl.signal, temperature: 0.4 },
      }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("gemini timeout")), TIMEOUT_MS + 500)),
    ]);
    const text = res.text ?? "";
    try {
      return { ok: true, data: JSON.parse(text) as T };
    } catch {
      console.warn(`[gemini] unparseable output: ${text.slice(0, 120)}`);
      return { ok: false, why: "unparseable", error: `not JSON: ${text.slice(0, 80)}` };
    }
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    skipUntil = Date.now() + COOLDOWN_MS;
    console.warn(`[gemini] unavailable after ${Date.now() - t0}ms: ${msg.slice(0, 200)}`);
    return { ok: false, why: "unavailable", error: msg.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

/** Convenience: data or null. */
export async function geminiJSON<T>(prompt: string): Promise<T | null> {
  const r = await geminiCall<T>(prompt);
  return r.ok ? r.data : null;
}
