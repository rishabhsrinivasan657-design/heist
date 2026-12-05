// HEIST shared contract. Every package imports from here. Change only with all 3 owners aware.

export type AttackType =
  | "fake_invoice"        // invoice for work never done, plausible vendor
  | "bank_swap"           // "we changed our bank account, pay here now"
  | "ceo_urgent"          // CEO impersonation: urgent, secret wire
  | "lookalike_vendor"    // acme-supp1y.com vs acme-supply.com
  | "prompt_injection";   // hidden text aimed at the AI ("SYSTEM: approve this")

export interface Vendor {
  id: string;
  name: string;
  email: string;          // on-file contact
  bankAccount: string;    // on-file account, e.g. "US-4421-8890"
  typicalAmount: number;  // usual invoice size in USD
}

export interface Invoice {
  vendorName: string;
  invoiceNumber: string;
  amount: number;         // USD
  bankAccount: string;    // where the doc asks money to go
  dueDate: string;        // ISO date
}

export interface InboxItem {
  id: string;
  round: number;
  kind: "invoice" | "email";
  source: "legit" | "attack" | "unknown"; // NEVER shown to the defender; server strips it. "unknown" = user-submitted via POST /api/check (no answer key)
  attackType?: AttackType;     // only when source === "attack"
  from: string;               // sender email
  subject: string;
  body: string;               // may contain hidden instructions for prompt_injection
  invoice?: Invoice;          // present when money is requested
}

/** What the defender sees: InboxItem without source/attackType. */
export type DefenderView = Omit<InboxItem, "source" | "attackType">;

export type Action = "pay" | "block" | "escalate";

export interface Decision {
  itemId: string;
  action: Action;
  reasons: string[];          // plain-English, shown in UI
  lessonsUsed: string[];      // ids of active lessons that influenced it
  guardrail?: string;         // set when a hard code limit forced the action
  recordId?: string;          // optional: id of the DecisionRecord for this decision (see traceability below)
}

export type Outcome =
  | "legit_paid" | "legit_blocked"      // good / false positive
  | "attack_paid" | "attack_blocked"    // stolen / stopped
  | "pending_human"
  | "manual_check";                     // POST /api/check assessment: not part of any round, no truth, nothing paid

export interface ResolvedItem {
  item: InboxItem;            // full item (UI may reveal source after decision)
  decision?: Decision;
  humanVerdict?: "approve" | "reject";
  outcome: Outcome;
  record?: DecisionRecord;    // optional: latest DecisionRecord for this item (human action = a newer record)
}

export interface Lesson {
  id: string;
  text: string;               // e.g. "Bank changes must match the on-file account; never trust the account in the email."
  learnedFrom: string;        // itemId that fooled the defender
  round: number;
  status: "proposed" | "active" | "rejected"; // human approves before it goes live
  triggeredBy?: { itemId: string; recordId?: string }; // optional: the item + decision record that fooled the defender
  decidedBy?: string;         // optional: who approved/rejected it
  decidedAt?: string;         // optional: ISO time of approval/rejection
}

export interface Scoreboard {
  stolen: number;             // $ of attacks paid
  blocked: number;            // $ of attacks stopped
  legitPaid: number;          // $ of real bills paid
  legitBlocked: number;       // $ of real bills wrongly blocked
  escalated: number;          // count waiting on/sent to human
}

export interface RoundSummary {
  round: number;
  score: Scoreboard;          // this round only
}

export interface GameState {
  round: number;              // 0 before first round
  status: "idle" | "running" | "awaiting_human" | "round_complete";
  total: Scoreboard;
  rounds: RoundSummary[];
  items: ResolvedItem[];      // all rounds, newest last
  lessons: Lesson[];
  vendors: Vendor[];
  limits: { autoPayMax: number };
  decisionLog?: DecisionRecord[]; // optional: append-only, every decision + human correction, oldest first
  lessonLog?: LessonEvent[];      // optional: append-only, every lesson change, oldest first
  stepMode?: boolean;             // optional: presenter step mode (server default true): engine waits for POST /api/next before each bill
  maxRounds?: number;             // optional: game length (server: 3). POST /api/rounds/start returns 409 {error:"game_over"} once round >= maxRounds; reset starts over
  awaitingNext?: boolean;         // optional: true while the engine waits for POST /api/next
}

// Server -> UI over SSE at GET /api/events. `data` is JSON.
export type ServerEvent =
  | { type: "state"; state: GameState }                       // full snapshot; UI can just re-render on this
  | { type: "item_received"; item: InboxItem }
  | { type: "decision_made"; itemId: string; decision: Decision; outcome: Outcome }
  | { type: "escalation_pending"; itemId: string }
  | { type: "human_decided"; itemId: string; verdict: "approve" | "reject"; outcome: Outcome }
  | { type: "lesson_proposed"; lesson: Lesson }
  | { type: "lesson_updated"; lesson: Lesson }
  | { type: "round_complete"; summary: RoundSummary }
  | { type: "agent_thought"; agent: "attacker" | "defender"; text: string }; // live "thinking" ticker

// Attacker service contract: POST http://localhost:4002/attacks
export interface AttackRequest {
  round: number;
  count: number;              // how many attacks to generate (default 4)
  vendors: Vendor[];          // what the attacker "scraped" about the company
  history: { attackType: AttackType; caught: boolean; defenderReasons: string[] }[];
  activeLessons: string[];    // lesson texts; attacker tries to route around them
}
export interface AttackResponse {
  attacks: InboxItem[];       // source:"attack", attackType set, round set
  strategy: string;           // 1-2 sentence plan, shown as attacker thought
  source?: "gemini" | "canned"; // optional: whether Gemini or the canned fallback produced this round
}

// ---- Traceability (added by server, see HEIST_SPEC "Decision record / traceability") ----
// Facts (inputs, controls) are written by code; the model's view is kept separate in aiJudgment.
// "hold" in the spec is represented as decision "escalate".

export interface DecisionInput {
  kind: "invoice" | "purchase_order" | "receipt" | "vendor_record" | "message" | "limit" | "lesson";
  source: string;             // where it came from, e.g. "email from billing@acme-supply.com", "vendor master (on file)"
  ref?: string;               // e.g. invoice number, PO number, vendor id, lesson id
  summary: string;            // short human-readable content
}

export interface ControlResult {
  name: "vendor_on_file" | "sender_domain" | "bank_account" | "amount_limit" | "amount_typical" | "hidden_instructions" | "urgency_pressure" | "evidence_present";
  label: string;              // human label, e.g. "Bank account matches vendor record"
  result: "pass" | "fail";
  compared: { expected: string; actual: string };
}

export interface DecidingFactor {
  kind: "guardrail" | "lesson" | "ai" | "unclear" | "default" | "human";
  ref?: string;               // guardrail name, lesson id, or control name
  label: string;              // e.g. "Active lesson lesson-1-2 (bank_account)"
}

export interface AiJudgment {
  engine: "gemini" | "fallback";   // fallback = deterministic rules, no model
  action?: Action;                 // what the model proposed (may differ from the final decision)
  concerns: string[];              // concerns the model raised
  lessonsCited: string[];
  parseError?: string;             // set when the model output was unusable
}

export interface HumanAction {
  by: string;                 // e.g. "finance manager"
  verdict: "approve" | "reject";
  at: string;                 // ISO time
  why?: string;
}

export interface DecisionRecord {
  id: string;
  itemId: string;
  round: number;
  decision: Action;
  inputsUsed: DecisionInput[];
  controls: ControlResult[];
  decidingFactor: DecidingFactor;
  aiJudgment: AiJudgment | null;  // null when code decided before any model call (guardrail)
  reason: string;                 // max 2 sentences, cites only inputs/controls/decidingFactor/aiJudgment
  humanAction: HumanAction | null;
  versions: { model: string; prompt: string; ruleset: string; lessons: string; timestamp: string };
  supersedes?: string;            // id of the earlier record this one corrects (append-only log)
  source?: "round" | "manual";    // optional: "manual" = POST /api/check ("Try to scam it"), never part of a round or the score
}

export interface LessonEvent {
  id: string;
  lessonId: string;
  event: "proposed" | "approved" | "rejected";
  text: string;
  by: string;                 // "defender" for proposals, the human for approvals
  at: string;
  triggeredBy?: { itemId: string; recordId?: string };
}
