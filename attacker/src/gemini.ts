import { GoogleGenAI } from "@google/genai";
import type { LLM } from "./attacker.ts";
import { LLM_TIMEOUT_MS } from "./attacker.ts";

/** Returns null when there is no key, so callers drop straight to canned attacks. */
export function makeGeminiLLM(
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
): LLM | null {
  if (!apiKey) return null;
  const ai = new GoogleGenAI({ apiKey });
  return async (prompt: string) => {
    const res = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 1.0,
        abortSignal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      },
    });
    return res.text ?? "";
  };
}
