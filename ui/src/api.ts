import type { ResolvedItem, ServerEvent } from "../../shared/types";
import { createMockTransport } from "./mock";

export type Verdict = "approve" | "reject";

/** "Try to scam it": a pasted bill, assessed with the current rules. Nothing is paid. */
export interface CheckRequest {
  vendorName: string;
  fromEmail: string;
  subject: string;
  body: string;
  amount: number;
  bankAccount: string;
}

export interface Transport {
  mode: "live" | "mock";
  /** Subscribe to the event stream. Returns an unsubscribe fn. */
  subscribe(onEvent: (e: ServerEvent) => void, onConn: (ok: boolean) => void): () => void;
  startRound(): Promise<void>;
  reset(): Promise<void>;
  decideEscalation(itemId: string, verdict: Verdict): Promise<void>;
  decideLesson(lessonId: string, verdict: Verdict): Promise<void>;
  autoplay?(): Promise<void>;
  /** Presenter step mode (server): release the next bill / toggle stepping. */
  next?(): Promise<void>;
  setStepMode?(on: boolean): Promise<void>;
  /** POST /api/check: assess one pasted bill (no money moves). */
  check?(req: CheckRequest): Promise<ResolvedItem>;
}

const EVENT_TYPES: ServerEvent["type"][] = [
  "state",
  "item_received",
  "decision_made",
  "escalation_pending",
  "human_decided",
  "lesson_proposed",
  "lesson_updated",
  "round_complete",
  "agent_thought",
];

function createLiveTransport(base: string): Transport {
  const url = base.replace(/\/$/, "");
  async function post(path: string, body?: unknown) {
    const res = await fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok && res.status !== 409) throw new Error(`${path} → ${res.status}`);
  }
  return {
    mode: "live",
    subscribe(onEvent, onConn) {
      let es: EventSource | null = null;
      let closed = false;
      let retry: ReturnType<typeof setTimeout> | undefined;

      const handle = (name: string | null, raw: string) => {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
            onEvent(parsed as ServerEvent);
          } else if (name) {
            // Named SSE event whose data is only the payload.
            onEvent(name === "state" ? ({ type: "state", state: parsed } as ServerEvent) : ({ type: name, ...parsed } as ServerEvent));
          }
        } catch {
          /* ignore malformed frames, never crash the demo */
        }
      };

      const connect = () => {
        if (closed) return;
        // Initial snapshot even if the stream is slow to send one.
        fetch(url + "/api/state")
          .then((r) => (r.ok ? r.json() : null))
          .then((s) => s && onEvent({ type: "state", state: s }))
          .catch(() => {});
        es = new EventSource(url + "/api/events");
        es.onopen = () => onConn(true);
        es.onmessage = (m) => handle(null, m.data);
        for (const t of EVENT_TYPES) es.addEventListener(t, (m) => handle(t, (m as MessageEvent).data));
        es.onerror = () => {
          onConn(false);
          es?.close();
          retry = setTimeout(connect, 1500);
        };
      };
      connect();
      return () => {
        closed = true;
        clearTimeout(retry);
        es?.close();
      };
    },
    startRound: () => post("/api/rounds/start"),
    reset: () => post("/api/reset"),
    decideEscalation: (id, verdict) => post(`/api/escalations/${encodeURIComponent(id)}`, { verdict }),
    decideLesson: (id, verdict) => post(`/api/lessons/${encodeURIComponent(id)}`, { verdict }),
    autoplay: () => post("/api/demo/autoplay"),
    next: () => post("/api/next"),
    setStepMode: (on) => post("/api/step-mode", { on }),
    async check(req) {
      const res = await fetch(url + "/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.item) throw new Error(data?.error ?? `Check failed (${res.status})`);
      return data.item as ResolvedItem;
    },
  };
}

// URL overrides for demo safety: ?mock forces the scripted story, ?api=http://host:port forces live.
const params = new URLSearchParams(window.location.search);
const API_URL = params.has("mock")
  ? undefined
  : params.get("api")?.trim() || (import.meta.env.VITE_API_URL as string | undefined)?.trim();

export const transport: Transport = API_URL ? createLiveTransport(API_URL) : createMockTransport();
