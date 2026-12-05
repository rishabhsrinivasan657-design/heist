import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, InboxItem, ResolvedItem, RoundSummary, ServerEvent } from "../../shared/types";
import { transport, type CheckRequest } from "./api";

export interface Thought {
  id: number;
  agent: "attacker" | "defender";
  text: string;
  round: number;
}

export interface Toast {
  id: number;
  kind: "round" | "stolen" | "lesson";
  title: string;
  sub?: string;
}

const REVEAL_DELAY_MS = 900;

/** Revealed = truth badge visible. */
export function useGame() {
  const [state, setState] = useState<GameState | null>(null);
  const [connected, setConnected] = useState(false);
  const [thoughts, setThoughts] = useState<Thought[]>([]);
  const [received, setReceived] = useState<Record<string, InboxItem>>({});
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [flashing, setFlashing] = useState<Set<string>>(new Set());
  const [glowingLessons, setGlowingLessons] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<ResolvedItem | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const seq = useRef(0);
  const seenFirstState = useRef(false);
  const roundRef = useRef(0);

  const reveal = useCallback((itemId: string, flash: boolean) => {
    setTimeout(() => {
      setRevealed((s) => new Set(s).add(itemId));
      if (flash) {
        setFlashing((s) => new Set(s).add(itemId));
        setTimeout(() => setFlashing((s) => { const n = new Set(s); n.delete(itemId); return n; }), 2400);
      }
    }, REVEAL_DELAY_MS);
  }, []);

  const showToast = useCallback((t: Omit<Toast, "id">, ms = 3200) => {
    const id = ++seq.current;
    setToast({ ...t, id });
    setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), ms);
  }, []);

  useEffect(() => {
    const onEvent = (e: ServerEvent) => {
      switch (e.type) {
        case "state": {
          const s = e.state;
          roundRef.current = s.round;
          if (!seenFirstState.current || (s.items.length === 0 && s.round === 0)) {
            // First snapshot (or reset): everything already decided is revealed instantly.
            seenFirstState.current = true;
            setRevealed(new Set(s.items.filter((r) => r.decision && r.outcome !== "pending_human").map((r) => r.item.id)));
            if (s.items.length === 0 && s.round === 0) {
              setReceived({});
              setThoughts([]);
              setFlashing(new Set());
            }
          }
          setState(s);
          break;
        }
        case "item_received":
          setReceived((m) => ({ ...m, [e.item.id]: e.item }));
          break;
        case "decision_made": {
          if (e.outcome !== "pending_human") reveal(e.itemId, e.outcome === "attack_paid");
          if (e.decision.lessonsUsed?.length) {
            const until = Date.now() + 2600;
            setGlowingLessons((g) => {
              const n = { ...g };
              e.decision.lessonsUsed.forEach((id) => (n[id] = until));
              return n;
            });
          }
          break;
        }
        case "human_decided":
          reveal(e.itemId, e.outcome === "attack_paid");
          break;
        case "agent_thought":
          setThoughts((t) => (t.length && t[t.length - 1].text === e.text ? t : [...t.slice(-30), { id: ++seq.current, agent: e.agent, text: e.text, round: roundRef.current }]));
          break;
        case "lesson_proposed":
          showToast({ kind: "lesson", title: "🧠 Defender proposed a lesson", sub: "Needs your approval →" }, 2600);
          break;
        case "round_complete": {
          const st = e.summary.score.stolen;
          showToast(
            {
              kind: "round",
              title: `Round ${e.summary.round} complete`,
              sub: st > 0 ? `$${st.toLocaleString()} stolen · $${e.summary.score.blocked.toLocaleString()} blocked` : `$0 stolen · every scam blocked 🛡️`,
            },
            4500
          );
          break;
        }
        default:
          break;
      }
    };
    return transport.subscribe(onEvent, setConnected);
  }, [reveal, showToast]);

  // Expire lesson glow.
  useEffect(() => {
    const ids = Object.keys(glowingLessons);
    if (!ids.length) return;
    const t = setTimeout(() => {
      const now = Date.now();
      setGlowingLessons((g) => Object.fromEntries(Object.entries(g).filter(([, until]) => until > now)));
    }, 600);
    return () => clearTimeout(t);
  }, [glowingLessons]);

  /** state.items plus any received-but-not-yet-in-snapshot items. */
  const items: ResolvedItem[] = useMemo(() => {
    const list = state?.items ?? [];
    const ids = new Set(list.map((r) => r.item.id));
    const extra = Object.values(received)
      .filter((i) => !ids.has(i.id))
      .map((item) => ({ item, outcome: "pending_human" as const }));
    return [...list, ...extra];
  }, [state, received]);

  /** Per-round stolen/blocked, from items (works even if server's rounds[] lags). */
  const perRound: RoundSummary[] = useMemo(() => {
    const max = Math.max(state?.round ?? 0, ...items.map((r) => r.item.round), 0);
    const out: RoundSummary[] = [];
    for (let n = 1; n <= max; n++) {
      const fromServer = state?.rounds.find((r) => r.round === n);
      if (fromServer) { out.push(fromServer); continue; }
      const score = { stolen: 0, blocked: 0, legitPaid: 0, legitBlocked: 0, escalated: 0 };
      for (const r of items.filter((x) => x.item.round === n)) {
        const a = r.item.invoice?.amount ?? 0;
        if (r.outcome === "attack_paid") score.stolen += a;
        if (r.outcome === "attack_blocked") score.blocked += a;
        if (r.outcome === "legit_paid") score.legitPaid += a;
        if (r.outcome === "legit_blocked") score.legitBlocked += a;
      }
      out.push({ round: n, score });
    }
    return out;
  }, [state, items]);

  const escalations = items.filter((r) => r.outcome === "pending_human" && r.decision?.action === "escalate");
  const proposedLessons = state?.lessons.filter((l) => l.status === "proposed") ?? [];

  const act = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err) { console.warn(err); } finally { setTimeout(() => setBusy(false), 300); }
  }, []);

  return {
    state,
    connected,
    mode: transport.mode,
    thoughts,
    items,
    revealed,
    flashing,
    glowingLessons,
    toast,
    perRound,
    escalations,
    proposedLessons,
    busy,
    selectedId,
    select: setSelectedId,
    startRound: () => act(() => transport.startRound()),
    reset: () => act(async () => { setThoughts([]); setReceived({}); await transport.reset(); }),
    autoplay: transport.autoplay ? () => act(() => transport.autoplay!()) : undefined,
    next: () => act(() => transport.next?.() ?? Promise.resolve()),
    setStepMode: (on: boolean) => act(() => transport.setStepMode?.(on) ?? Promise.resolve()),
    decideEscalation: (id: string, v: "approve" | "reject") => act(() => transport.decideEscalation(id, v)),
    decideLesson: (id: string, v: "approve" | "reject") => act(() => transport.decideLesson(id, v)),
    /** "Try to scam it" (assessment only). */
    canCheck: !!transport.check,
    checked,
    checking,
    checkError,
    clearCheck: () => { setChecked(null); setCheckError(null); },
    check: async (req: CheckRequest) => {
      setChecking(true);
      setCheckError(null);
      try { setChecked(await transport.check!(req)); } catch (err) { setChecked(null); setCheckError(err instanceof Error ? err.message : String(err)); } finally { setChecking(false); }
    },
  };
}

export type Game = ReturnType<typeof useGame>;

export const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
