// Decision record (traceability) as the UI consumes it: shared/types DecisionRecord, normalized
// loosely so the panel still renders if a field is missing or the server sends a bare Decision.
import type { Lesson, ResolvedItem } from "../../shared/types";

export interface ControlView {
  key: string; // control name, e.g. "bank_account"
  label: string;
  result: string; // "pass" | "fail"
  compared?: { expected: string; actual: string };
}

export interface RecordView {
  id?: string;
  supersedes?: string;
  decision: string;
  reason: string;
  inputs: { kind: string; source: string; ref?: string; summary?: string }[];
  controls: ControlView[];
  deciding?: { kind: string; ref?: string; label: string; controlKey?: string };
  ai?: { engine?: string; action?: string; concerns: string[]; lessonsCited: string[]; parseError?: string } | null;
  human?: { by: string; verdict: string; at?: string; why?: string } | null;
  versions?: Record<string, string>;
  synthesized?: boolean;
}

type Obj = Record<string, unknown>;
const s = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "string" ? v : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const GUARDRAIL_CONTROL: Record<string, string> = { over_auto_pay_limit: "amount_limit" };

export function getRecord(r: ResolvedItem): RecordView | undefined {
  const d = r.decision;
  const src = (r.record ?? (d as unknown as Obj | undefined)?.record) as Obj | undefined;
  if (!src) {
    if (!d) return undefined;
    return {
      decision: d.action,
      reason: d.reasons[0] ?? "",
      inputs: [],
      controls: [],
      deciding: d.guardrail
        ? { kind: "guardrail", ref: d.guardrail, label: d.guardrail.replace(/_/g, " "), controlKey: GUARDRAIL_CONTROL[d.guardrail] }
        : d.lessonsUsed?.[0]
          ? { kind: "lesson", ref: d.lessonsUsed[0], label: `Active lesson ${d.lessonsUsed[0]}` }
          : undefined,
      ai: d.reasons.length > 1 ? { concerns: d.reasons.slice(1), lessonsCited: [] } : null,
      human: r.humanVerdict ? { by: "Finance manager", verdict: r.humanVerdict } : null,
      synthesized: true,
    };
  }

  const controls: ControlView[] = arr(src.controls).map((c) => {
    const o = c as Obj;
    const cmp = o.compared as Obj | undefined;
    return {
      key: s(o.name),
      label: s(o.label ?? o.name),
      result: s(o.result),
      compared: cmp ? { expected: s(cmp.expected), actual: s(cmp.actual) } : undefined,
    };
  });

  const df = src.decidingFactor as Obj | string | undefined;
  let deciding: RecordView["deciding"];
  if (typeof df === "string") deciding = { kind: "other", label: df };
  else if (df) {
    const ref = df.ref === undefined ? undefined : s(df.ref);
    const label = s(df.label ?? ref ?? df.kind);
    const inParens = label.match(/\(([a-z_]+)\)/)?.[1];
    const keys = new Set(controls.map((c) => c.key));
    const controlKey =
      (ref && keys.has(ref) ? ref : undefined) ??
      (inParens && keys.has(inParens) ? inParens : undefined) ??
      (ref ? GUARDRAIL_CONTROL[ref] : undefined);
    deciding = { kind: s(df.kind), ref, label, controlKey };
  }

  const ai = src.aiJudgment as Obj | null | undefined;
  const ha = src.humanAction as Obj | null | undefined;
  const versions = src.versions as Obj | undefined;
  return {
    id: src.id ? s(src.id) : undefined,
    supersedes: src.supersedes ? s(src.supersedes) : undefined,
    decision: s(src.decision ?? d?.action),
    reason: s(src.reason ?? d?.reasons[0]),
    inputs: arr(src.inputsUsed).map((i) => {
      const o = i as Obj;
      return { kind: s(o.kind), source: s(o.source), ref: o.ref ? s(o.ref) : undefined, summary: o.summary ? s(o.summary) : undefined };
    }),
    controls,
    deciding,
    ai: ai
      ? {
          engine: ai.engine ? s(ai.engine) : undefined,
          action: ai.action ? s(ai.action) : undefined,
          concerns: arr(ai.concerns).map(s),
          lessonsCited: arr(ai.lessonsCited).map(s),
          parseError: ai.parseError ? s(ai.parseError) : undefined,
        }
      : null,
    human: ha ? { by: s(ha.by), verdict: s(ha.verdict), at: ha.at ? s(ha.at) : undefined, why: ha.why ? s(ha.why) : undefined } : null,
    versions: versions ? Object.fromEntries(Object.entries(versions).map(([k, v]) => [k, s(v)])) : undefined,
  };
}

/** Which item fooled the defender into this lesson. */
export function lessonTriggerItemId(l: Lesson): string | undefined {
  return l.triggeredBy?.itemId ?? l.learnedFrom;
}

export function fmtTime(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
