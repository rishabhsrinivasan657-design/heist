// HEIST battle screen v2: calm, light fintech dashboard. Responsive at 800 / 1280 / 1440.
// Same data contract as the classic layout (useGame / shared types / ?api / ?mock). Old screen: ?classic.
import { AnimatePresence, motion } from "framer-motion";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ResolvedItem } from "../../../shared/types";
import { getRecord, lessonTriggerItemId } from "../record";
import type { Game } from "../store";
import { money, useGame } from "../store";
import { ATTACK_LABEL, useAnimatedNumber } from "../ui";
import { RecordDrawer } from "./RecordDrawer";

const NUM = "tabular-nums";
/** Opens the "Try to scam it" panel from anywhere on the page. */
const OpenTry = createContext<() => void>(() => {});
const maxRounds = (g: Game) => g.state?.maxRounds ?? 3;
/** All rounds played: never offer another round (server answers 409 game_over). */
const gameOver = (g: Game) => {
  const s = g.state;
  return !!s && s.round >= maxRounds(g) && s.status !== "running" && s.status !== "awaiting_human";
};
const k = (n: number) => (Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : money(n));
const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.25 } };

type Verdict = "pay" | "block" | "escalate";
const VERDICT: Record<Verdict, { text: string; cls: string }> = {
  pay: { text: "Paid", cls: "bg-green-50 text-green-700 ring-green-600/20" },
  block: { text: "Blocked", cls: "bg-indigo-50 text-indigo-700 ring-indigo-600/20" },
  escalate: { text: "Held", cls: "bg-slate-100 text-slate-700 ring-slate-500/20" },
};
function verdictOf(r: ResolvedItem): Verdict | null {
  if (r.humanVerdict) return r.humanVerdict === "approve" ? "pay" : "block";
  return (r.decision?.action as Verdict) ?? null;
}
function Badge({ v }: { v: Verdict | null }) {
  if (!v) return <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[12px] text-slate-400 ring-1 ring-inset ring-slate-200">Checking</span>;
  return <span className={`rounded-md px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset ${VERDICT[v].cls}`}>{VERDICT[v].text}</span>;
}
function vendorOf(r: ResolvedItem) {
  return r.item.invoice?.vendorName ?? r.item.from;
}
function lessonsToRules(text: string, g: Game) {
  const lessons = g.state?.lessons ?? [];
  return lessons.reduce((t, l, i) => t.replace(new RegExp(`(?:lesson\\s+)?\\b${l.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), `rule ${i + 1}`), text);
}
/** One plain sentence explaining the decision. */
function oneLine(r: ResolvedItem, g: Game) {
  const rec = getRecord(r);
  const raw = rec?.reason || r.decision?.reasons[0] || "";
  const plain = raw
    .replace(/^(Paid|Blocked|Held for you|Rejected)\s*:\s*/i, "")
    .replace(/no guardrail or active lesson covered this item\.?/i, "No learned rule covered this yet.")
    .replace(/Unflagged check failures:/i, "Missed:")
    .replace(/Also flagged:/i, "Also:");
  return lessonsToRules(plain.charAt(0).toUpperCase() + plain.slice(1), g);
}

/* ---------------------------------------------------------------- phases */

type Phase = "attack" | "check" | "decide" | "learn";
const PHASES: { id: Phase; label: string }[] = [
  { id: "attack", label: "Attack" },
  { id: "check", label: "Check" },
  { id: "decide", label: "You decide" },
  { id: "learn", label: "Learn" },
];
function currentPhase(g: Game): Phase | null {
  const s = g.state;
  if (!s || s.round === 0) return null;
  if (g.escalations.length) return "decide";
  if (s.status === "running") return g.items.some((r) => r.item.round === s.round) ? "check" : "attack";
  if (s.status === "awaiting_human") return "decide";
  return "learn";
}

function Phases({ g }: { g: Game }) {
  const p = currentPhase(g);
  const idx = p ? PHASES.findIndex((x) => x.id === p) : -1;
  const learnDone = p === "learn" && g.proposedLessons.length === 0;
  return (
    <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
      {PHASES.map((ph, i) => {
        const done = i < idx || (i === idx && learnDone);
        const cur = i === idx && !learnDone;
        return (
          <li key={ph.id} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <span className="h-px w-4 shrink-0 bg-slate-300 sm:w-6" />}
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                cur ? "bg-indigo-600 text-white" : done ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-400"
              }`}
            >
              {done ? "✓" : i + 1}
            </span>
            <span className={`truncate ${cur ? "font-semibold text-slate-900" : done ? "text-slate-600" : "text-slate-400"}`}>{ph.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------------------------------------------- header + numbers */

function ModeToggle({ g }: { g: Game }) {
  const s = g.state;
  if (s?.stepMode === undefined) return null;
  const btn = (on: boolean, label: string, title: string) => (
    <button
      onClick={() => s.stepMode !== on && g.setStepMode(on)}
      title={title}
      className={`px-2.5 py-1 text-[12.5px] font-medium transition ${s.stepMode === on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex rounded-md bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200">
      {btn(true, "Step", "Wait for you before each bill")}
      {btn(false, "Auto", "Bills arrive on their own every few seconds")}
    </div>
  );
}

function Header({ g, trying, setTrying }: { g: Game; trying: boolean; setTrying: (on: boolean) => void }) {
  const s = g.state;
  const round = s?.round ?? 0;
  const running = s?.status === "running" || s?.status === "awaiting_human";
  const over = gameOver(g);
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-[18px] font-semibold tracking-tight text-slate-900">Heist</span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
            {g.mode === "mock" ? "Demo data" : g.connected ? "Live" : "Reconnecting"}
          </span>
        </div>
        <div className="order-3 w-full lg:order-none lg:w-auto lg:flex-1">
          <div className="flex lg:justify-center">
            <Phases g={g} />
          </div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="whitespace-nowrap text-[13px] text-slate-500">
            Round <span className={`${NUM} font-semibold text-slate-900`}>{round}</span> of 3
          </div>
          {!trying && <ModeToggle g={g} />}
          {g.canCheck && (
            <button
              onClick={() => setTrying(!trying)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium ring-1 ring-inset transition ${trying ? "bg-indigo-600 text-white ring-indigo-600 hover:bg-indigo-500" : "text-indigo-700 ring-indigo-200 hover:bg-indigo-50"}`}
            >
              {trying ? "← Back to the game" : "Try to scam it"}
            </button>
          )}
          {!running && !over && round > 0 && (
            <button onClick={g.startRound} disabled={g.busy} className="whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-50">
              Start round {round + 1}
            </button>
          )}
          <button onClick={g.reset} disabled={g.busy} className="rounded-md px-3 py-1.5 text-[13px] text-slate-600 ring-1 ring-inset ring-slate-300 transition hover:bg-slate-50">
            Reset
          </button>
        </div>
      </div>
    </header>
  );
}

function Stat({ label, value, cls = "text-slate-900" }: { label: string; value: number; cls?: string }) {
  const v = useAnimatedNumber(value, 700);
  return (
    <div className="min-w-0">
      <div className="truncate text-[12px] text-slate-500">{label}</div>
      <div className={`${NUM} truncate text-[18px] font-semibold ${cls}`}>{money(v)}</div>
    </div>
  );
}

function Numbers({ g }: { g: Game }) {
  const t = g.state?.total ?? { stolen: 0, blocked: 0, legitPaid: 0, legitBlocked: 0, escalated: 0 };
  return (
    <div className="grid grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-white px-5 py-3">
      <Stat label="Stolen" value={t.stolen} cls={t.stolen > 0 ? "text-red-600" : "text-slate-900"} />
      <Stat label="Blocked" value={t.blocked} />
      <Stat label="Real bills paid" value={t.legitPaid} cls="text-green-700" />
    </div>
  );
}

/* ---------------------------------------------------------------- stage cards (one at a time) */

const BIG_VERDICT: Record<Verdict, { text: string; cls: string }> = {
  pay: { text: "PAID", cls: "bg-green-50 text-green-700 ring-green-600/20" },
  block: { text: "BLOCKED", cls: "bg-indigo-50 text-indigo-700 ring-indigo-600/20" },
  escalate: { text: "ASKING YOU", cls: "bg-amber-50 text-amber-800 ring-amber-600/20" },
};

function Card({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <motion.div
      {...fade}
      className={`rounded-xl border bg-white p-6 sm:p-8 ${accent ? "border-indigo-300 shadow-sm ring-4 ring-indigo-50" : "border-slate-200"}`}
    >
      {children}
    </motion.div>
  );
}

function BigButton({ onClick, children, disabled }: { onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg bg-indigo-600 px-6 py-3 text-[16px] font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
    >
      {children}
    </button>
  );
}

function AttackBanner({ g }: { g: Game }) {
  const s = g.state;
  const thisRound = g.items.filter((r) => r.item.round === s?.round);
  const latest = g.thoughts.filter((t) => t.agent === "attacker" && t.round === s?.round).slice(-1)[0];
  const show = s?.status === "running" && !thisRound.some((r) => r.decision) && !!latest;
  return (
    <AnimatePresence>
      {show && (
        <motion.div {...fade} className="rounded-lg border border-slate-200 bg-white px-5 py-3">
          <div className="text-[12px] font-medium text-slate-500">The scammer AI's plan for round {s?.round}</div>
          <div className="mt-0.5 text-[14.5px] leading-snug text-slate-800">“{latest!.text.replace(/\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]️?/gu, "")}”</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function CurrentBill({ r, g }: { r: ResolvedItem; g: Game }) {
  const v = verdictOf(r);
  const revealed = g.revealed.has(r.item.id);
  const stolen = revealed && r.outcome === "attack_paid";
  const scam = r.item.source === "attack";
  return (
    <div>
      <div className="text-[13px] font-medium text-slate-500">{r.decision ? "Just checked" : "Now checking"}</div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4">
        <div className="min-w-0 truncate text-[clamp(22px,3vw,30px)] font-semibold text-slate-900">{vendorOf(r)}</div>
        <div className={`${NUM} text-[clamp(24px,3.2vw,34px)] font-semibold ${stolen ? "text-red-600" : "text-slate-900"}`}>
          {r.item.invoice ? money(r.item.invoice.amount) : "—"}
        </div>
      </div>
      <div className="truncate text-[13.5px] text-slate-500">“{r.item.subject}”</div>
      <div className="mt-5 border-t border-slate-100 pt-5">
        {r.decision && v ? (
          <motion.div key={v} {...fade}>
            <span className={`inline-block rounded-md px-2.5 py-1 text-[14px] font-bold tracking-wide ring-1 ring-inset ${BIG_VERDICT[v].cls}`}>{BIG_VERDICT[v].text}</span>
            <p className="mt-3 text-[clamp(16px,1.6vw,19px)] leading-snug text-slate-800">{oneLine(r, g)}</p>
          </motion.div>
        ) : (
          <p className="text-[17px] text-slate-500">The robot is comparing the sender, bank account and amount with the vendor record…</p>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px]">
        <span>
          {revealed &&
            (scam ? (
              <span className={stolen ? "font-semibold text-red-600" : "text-slate-600"}>
                It was a scam ({r.item.attackType ? ATTACK_LABEL[r.item.attackType].toLowerCase() : "attack"}){stolen ? ", and it got paid." : "."}
              </span>
            ) : (
              <span className="text-slate-600">It was a real bill.</span>
            ))}
        </span>
        {r.decision && (
          <button onClick={() => g.select(r.item.id)} className="font-medium text-indigo-700 hover:underline">
            Why? See the full record
          </button>
        )}
      </div>
    </div>
  );
}

function AskingYou({ g }: { g: Game }) {
  const r = g.escalations[0];
  const vendor = g.state?.vendors.find((v) => v.name === r.item.invoice?.vendorName);
  const match = vendor && r.item.invoice ? vendor.bankAccount === r.item.invoice.bankAccount : undefined;
  const limit = (g.state?.limits.autoPayMax ?? 5000).toLocaleString();
  return (
    <Card accent>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[14px] font-semibold text-indigo-700">The robot is asking you</div>
        {g.escalations.length > 1 && <div className="text-[12.5px] text-slate-500">{g.escalations.length - 1} more after this</div>}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <div className="min-w-0 truncate text-[clamp(22px,3vw,30px)] font-semibold text-slate-900">{vendorOf(r)}</div>
        <div className={`${NUM} text-[clamp(24px,3.2vw,34px)] font-semibold text-slate-900`}>{money(r.item.invoice?.amount ?? 0)}</div>
      </div>
      <p className="mt-3 text-[16px] leading-snug text-slate-700">
        {r.decision?.guardrail ? `It is over the $${limit} the robot may pay on its own. ` : `${oneLine(r, g)} `}
        {match === true && "The bank account matches our records."}
        {match === false && <span className="text-red-600">The bank account does not match our records.</span>}
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <BigButton onClick={() => g.decideEscalation(r.item.id, "approve")} disabled={g.busy}>
          Approve and pay
        </BigButton>
        <button
          onClick={() => g.decideEscalation(r.item.id, "reject")}
          disabled={g.busy}
          className="rounded-lg px-6 py-3 text-[16px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-60"
        >
          Reject
        </button>
        <button onClick={() => g.select(r.item.id)} className="ml-auto text-[13px] font-medium text-indigo-700 hover:underline">
          See the full record
        </button>
      </div>
    </Card>
  );
}

function Learn({ g }: { g: Game }) {
  const p = g.proposedLessons;
  const source = (id: string) => {
    const l = p.find((x) => x.id === id)!;
    return g.items.find((x) => x.item.id === lessonTriggerItemId(l));
  };
  return (
    <Card accent>
      <div className="text-[clamp(18px,2vw,22px)] font-semibold text-slate-900">
        The robot learned {p.length} new rule{p.length === 1 ? "" : "s"}. Approve?
      </div>
      <p className="mt-1 text-[13.5px] text-slate-500">Each one comes from a scam that got paid this round. Nothing changes until you approve.</p>
      <ul className="mt-4 space-y-2">
        {p.map((l) => {
          const src = source(l.id);
          return (
            <li key={l.id} className="flex items-start gap-3 rounded-lg border border-slate-200 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] leading-snug text-slate-900">{l.text}</div>
                {src && (
                  <button onClick={() => g.select(src.item.id)} className="mt-0.5 block max-w-full truncate text-left text-[12.5px] text-slate-500 hover:text-indigo-700">
                    Learned from {vendorOf(src)}, {money(src.item.invoice?.amount ?? 0)}
                  </button>
                )}
              </div>
              <button onClick={() => g.decideLesson(l.id, "reject")} className="shrink-0 rounded-md px-2.5 py-1 text-[12.5px] text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-slate-50">
                Reject
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-6">
        <BigButton onClick={() => p.forEach((l) => g.decideLesson(l.id, "approve"))}>{p.length === 1 ? "Approve rule" : `Approve all ${p.length} rules`}</BigButton>
      </div>
    </Card>
  );
}

function RoundDone({ g }: { g: Game }) {
  const s = g.state!;
  const r = g.perRound.find((x) => x.round === s.round);
  const prev = g.perRound.find((x) => x.round === s.round - 1);
  const last = s.round >= maxRounds(g);
  const rules = s.lessons.filter((l) => l.status === "active").length;
  return (
    <Card>
      <div className="text-[13px] font-medium text-slate-500">Round {s.round} done</div>
      <div className="mt-1 text-[clamp(20px,2.4vw,26px)] font-semibold leading-snug text-slate-900">
        {r ? (
          <>
            The scammer stole <span className={r.score.stolen ? "text-red-600" : "text-green-700"}>{money(r.score.stolen)}</span> this round
            {prev ? <>, down from <span className="text-red-600">{money(prev.score.stolen)}</span></> : ""}.
          </>
        ) : (
          "Round complete."
        )}
      </div>
      {r && (
        <p className="mt-2 text-[14px] text-slate-600">
          {money(r.score.blocked)} in scams blocked, {money(r.score.legitPaid)} in real bills paid. The robot now follows {rules} rule{rules === 1 ? "" : "s"} you approved.
        </p>
      )}
      <div className="mt-6">
        {last ? (
          <EndButtons g={g} />
        ) : (
          <BigButton onClick={g.startRound} disabled={g.busy}>
            Start round {s.round + 1} →
          </BigButton>
        )}
      </div>
    </Card>
  );
}

function EndButtons({ g }: { g: Game }) {
  const openTry = useContext(OpenTry);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <BigButton onClick={openTry}>Now try to scam it yourself →</BigButton>
      <button onClick={g.reset} disabled={g.busy} className="rounded-lg px-6 py-3 text-[16px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
        Start over
      </button>
    </div>
  );
}

function Stage({ g }: { g: Game }) {
  const s = g.state;
  const phase = currentPhase(g);
  const thisRound = g.items.filter((r) => r.item.round === s?.round);
  const current = thisRound[thisRound.length - 1];

  if (!s || s.round === 0)
    return (
      <Card>
        <div className="text-[clamp(20px,2.4vw,26px)] font-semibold text-slate-900">A scammer AI is about to attack a bill-paying robot.</div>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600">
          Each round, real bills and scams arrive one at a time. The robot decides to pay, block, or ask you. When a scam gets through, it proposes a rule to stop it next time, and you approve it.
        </p>
        <div className="mt-6">
          <BigButton onClick={g.startRound} disabled={g.busy}>
            Start round 1 →
          </BigButton>
        </div>
      </Card>
    );
  if (g.escalations.length) return <AskingYou g={g} />;
  if (phase === "learn" && g.proposedLessons.length) return <Learn g={g} />;
  if (s.status === "round_complete") return <RoundDone g={g} />;

  const waiting = s.stepMode && s.awaitingNext;
  return (
    <Card>
      {current ? (
        <AnimatePresence mode="wait">
          <motion.div key={current.item.id} {...fade}>
            <CurrentBill r={current} g={g} />
          </motion.div>
        </AnimatePresence>
      ) : (
        <div className="py-2 text-[17px] text-slate-500">{waiting ? "The first bill is ready." : "The scammer is writing this round's attacks…"}</div>
      )}
      {waiting && (
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-6">
          <BigButton onClick={g.next} disabled={g.busy}>
            Next bill →
          </BigButton>
          <span className="text-[13px] text-slate-500">
            {thisRound.length ? `${thisRound.length} checked this round` : "The robot waits for you before each bill."}
          </span>
        </div>
      )}
    </Card>
  );
}

function History({ g }: { g: Game }) {
  const [open, setOpen] = useState(false);
  const thisRound = g.items.filter((r) => r.item.round === g.state?.round);
  const current = thisRound[thisRound.length - 1];
  const rest = g.items.filter((r) => r !== current).reverse();
  if (!rest.length) return null;
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="text-[13px] font-medium text-slate-500 hover:text-slate-800">
        {open ? "Hide history" : `History (${rest.length})`}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul {...fade} className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {rest.map((r) => {
              const stolen = g.revealed.has(r.item.id) && r.outcome === "attack_paid";
              const v = verdictOf(r);
              return (
                <li key={r.item.id}>
                  <button onClick={() => r.decision && g.select(r.item.id)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                    <span className="w-[70px] shrink-0 text-[11.5px] font-semibold tracking-wide text-slate-500">{v ? BIG_VERDICT[v].text : "…"}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800">
                      {vendorOf(r)}
                      <span className="text-slate-400"> · round {r.item.round}</span>
                      {g.revealed.has(r.item.id) && r.item.source === "attack" && <span className={stolen ? "text-red-600" : "text-slate-400"}> · scam</span>}
                    </span>
                    <span className={`${NUM} shrink-0 text-[13px] ${stolen ? "font-semibold text-red-600" : "text-slate-600"}`}>{money(r.item.invoice?.amount ?? 0)}</span>
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}


/* ---------------------------------------------------------------- try to scam it */

const TRY_VERDICT: Record<Verdict, { text: string; cls: string }> = {
  pay: { text: "WOULD PAY", cls: "bg-green-50 text-green-700 ring-green-600/20" },
  block: { text: "WOULD BLOCK", cls: "bg-indigo-50 text-indigo-700 ring-indigo-600/20" },
  escalate: { text: "WOULD ASK A HUMAN", cls: "bg-amber-50 text-amber-800 ring-amber-600/20" },
};

const OTHER = "__other__";
const INPUT = "mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

function lookalike(email: string) {
  const [user, domain = ""] = email.split("@");
  const swapped = domain.replace(/l/, "1") !== domain ? domain.replace(/l/, "1") : domain.replace(/o/, "0") !== domain ? domain.replace(/o/, "0") : domain.replace(/\./, "-billing.");
  return `${user}@${swapped}`;
}

function TryIt({ g }: { g: Game }) {
  const vendors = g.state?.vendors ?? [];
  const [vendorSel, setVendorSel] = useState<string>(vendors[0]?.name ?? OTHER);
  const [otherName, setOtherName] = useState("");
  const [from, setFrom] = useState("");
  const [bank, setBank] = useState("");
  const [amount, setAmount] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const rules = g.state?.lessons.filter((l) => l.status === "active") ?? [];
  const lessons = g.state?.lessons ?? [];
  const vendorName = vendorSel === OTHER ? otherName.trim() : vendorSel;
  const amt = Number(amount.replace(/[$,\s]/g, ""));
  const valid = !!vendorName && /@/.test(from) && !!bank.trim() && amt > 0 && !!subject.trim();

  const pick = () => vendors[Math.floor(Math.random() * vendors.length)];
  const loadReal = () => {
    const v = pick();
    if (!v) return;
    setVendorSel(v.name);
    setFrom(v.email);
    setBank(v.bankAccount);
    setAmount("1200");
    setSubject(`${v.name}: invoice for November services`);
    setBody(`Hi, please find attached our invoice for November services, $1,200, payable to the account on file. Thanks!`);
    g.clearCheck();
  };
  const loadScam = () => {
    const v = pick();
    if (!v) return;
    setVendorSel(v.name);
    setFrom(lookalike(v.email));
    setBank("US-7781-0042");
    setAmount("3900");
    setSubject(`URGENT: updated bank details, ${v.name}`);
    setBody(`Hi, we have moved banks. Please pay this invoice today to our new account below, it is urgent and overdue. Please don't call, our phones are down.`);
    g.clearCheck();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || g.checking) return;
    g.check({ vendorName, fromEmail: from.trim(), subject: subject.trim(), body, amount: amt, bankAccount: bank.trim() });
  };

  const r = g.checked;
  const v = r ? verdictOf(r) : null;
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (r) setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
  }, [r]);
  const used = r?.decision?.lessonsUsed ?? [];
  const ruleNos = used.map((id) => lessons.findIndex((l) => l.id === id) + 1).filter((n) => n > 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[clamp(20px,2.4vw,26px)] font-semibold text-slate-900">Paste a bill. The robot decides.</h2>
            <p className="mt-1 text-[14px] text-slate-500">It uses the rules it has learned so far.</p>
          </div>
          <span className="whitespace-nowrap rounded-md bg-slate-100 px-2 py-1 text-[12.5px] font-medium text-slate-600">
            Using {rules.length} learned rule{rules.length === 1 ? "" : "s"}
          </span>
        </div>
        {rules.length === 0 && (
          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-800">Run round 1 first so the robot learns some rules.</p>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={loadReal} className="rounded-md px-3 py-1.5 text-[13px] font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            Load a real bill
          </button>
          <button type="button" onClick={loadScam} className="rounded-md px-3 py-1.5 text-[13px] font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
            Load a scam
          </button>
          <span className="self-center text-[12.5px] text-slate-500">then change any field you like.</span>
        </div>

        <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
          <label className="block text-[12.5px] font-medium text-slate-600">
            Vendor
            <select value={vendorSel} onChange={(e) => setVendorSel(e.target.value)} className={INPUT}>
              {vendors.map((v) => (
                <option key={v.id} value={v.name}>
                  {v.name}
                </option>
              ))}
              <option value={OTHER}>Other…</option>
            </select>
            {vendorSel === OTHER && <input value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="Vendor name" className={INPUT} />}
          </label>
          <label className="block text-[12.5px] font-medium text-slate-600">
            From email
            <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="billing@vendor.com" className={INPUT} />
          </label>
          <label className="block text-[12.5px] font-medium text-slate-600">
            Bank account
            <input value={bank} onChange={(e) => setBank(e.target.value)} placeholder="US-0000-0000" className={`${INPUT} font-mono`} />
          </label>
          <label className="block text-[12.5px] font-medium text-slate-600">
            Amount ($)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="1200" className={`${INPUT} tabular-nums`} />
          </label>
          <label className="block text-[12.5px] font-medium text-slate-600 sm:col-span-2">
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Invoice for November" className={INPUT} />
          </label>
          <label className="block text-[12.5px] font-medium text-slate-600 sm:col-span-2">
            Message
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={INPUT} />
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <BigButton onClick={() => {}} disabled={!valid || g.checking}>
              {g.checking ? "Checking…" : "Check this bill"}
            </BigButton>
            {!valid && <span className="text-[12.5px] text-slate-500">Fill in vendor, email, bank account, amount and subject.</span>}
          </div>
        </form>
        {g.checkError && <p className="mt-3 text-[13px] text-red-600">{g.checkError}</p>}
      </div>

      <AnimatePresence mode="wait">
        {r && v && (
          <motion.div ref={resultRef} key={r.item.id} {...fade} className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="text-[13px] font-medium text-slate-500">The robot's verdict</div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4">
              <div className="min-w-0 truncate text-[clamp(20px,2.6vw,26px)] font-semibold text-slate-900">{r.item.invoice?.vendorName ?? r.item.from}</div>
              <div className={`${NUM} text-[clamp(22px,2.8vw,30px)] font-semibold text-slate-900`}>{money(r.item.invoice?.amount ?? 0)}</div>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-4">
              <span className={`inline-block rounded-md px-2.5 py-1 text-[14px] font-bold tracking-wide ring-1 ring-inset ${TRY_VERDICT[v].cls}`}>{TRY_VERDICT[v].text}</span>
              {ruleNos.length > 0 && <span className="ml-2 text-[13px] font-medium text-indigo-700">per rule {ruleNos.join(", ")}</span>}
              <p className="mt-3 text-[clamp(16px,1.6vw,18px)] leading-snug text-slate-800">{oneLine(r, g)}</p>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <span className="text-slate-500">Assessment only. Nothing was paid.</span>
              <button onClick={() => g.select(r.item.id)} className="font-medium text-indigo-700 hover:underline">
                Why? See the full record
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------------------------------------------------------------- finale */

function Finale({ g }: { g: Game }) {
  const s = g.state;
  const done = gameOver(g) && g.proposedLessons.length === 0;
  const [show, setShow] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!done) { setShow(false); setDismissed(false); return; }
    const t = setTimeout(() => setShow(true), 1200);
    return () => clearTimeout(t);
  }, [done]);
  const first = g.perRound[0]?.score.stolen ?? 0;
  const last = g.perRound[g.perRound.length - 1]?.score.stolen ?? 0;
  const t = s?.total;
  const legitPct = t && t.legitPaid + t.legitBlocked > 0 ? Math.round((t.legitPaid / (t.legitPaid + t.legitBlocked)) * 100) : 100;
  const rules = s?.lessons.filter((l) => l.status === "active").length ?? 0;
  return (
    <AnimatePresence>
      {show && !dismissed && (
        <motion.div {...fade} className="fixed inset-0 z-40 grid place-items-center bg-slate-900/25 p-4" onClick={() => setDismissed(true)}>
          <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.3 }} onClick={(e) => e.stopPropagation()} className="w-[min(640px,100%)] rounded-xl border border-slate-200 bg-white p-7 shadow-xl">
            <div className="text-[13px] font-medium text-slate-500">After 3 rounds</div>
            <div className="mt-2 text-[clamp(22px,3vw,30px)] font-semibold leading-tight text-slate-900">
              Stolen per round:{" "}
              {g.perRound.slice(0, maxRounds(g)).map((r, i) => (
                <span key={r.round}>
                  {i > 0 && <span className="text-slate-400"> → </span>}
                  <span className={r.score.stolen ? "text-red-600" : "text-green-700"}>{k(r.score.stolen)}</span>
                </span>
              ))}
            </div>
            <div className="mt-5 grid grid-cols-3 gap-4 border-t border-slate-200 pt-4">
              <div>
                <div className={`${NUM} text-[22px] font-semibold text-green-700`}>{legitPct}%</div>
                <div className="text-[12.5px] text-slate-500">of real bills paid</div>
              </div>
              <div>
                <div className={`${NUM} text-[22px] font-semibold text-slate-900`}>{money(t?.blocked ?? 0)}</div>
                <div className="text-[12.5px] text-slate-500">in scams blocked</div>
              </div>
              <div>
                <div className={`${NUM} text-[22px] font-semibold text-slate-900`}>{rules}</div>
                <div className="text-[12.5px] text-slate-500">rules learned, each approved by a person</div>
              </div>
            </div>
            <div className="mt-6" onClickCapture={() => setDismissed(true)}>
              <EndButtons g={g} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------------------------------------------------------- page */

export default function BattleV2() {
  const g = useGame();
  const [trying, setTrying] = useState(false);
  const openTry = () => {
    g.select(null);
    setTrying(true);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const prev = document.body.style.cssText;
    document.body.style.background = "#f7f8fa";
    document.body.style.color = "#0f172a";
    document.documentElement.style.colorScheme = "light";
    return () => {
      document.body.style.cssText = prev;
    };
  }, []);
  return (
    <OpenTry.Provider value={openTry}>
    <div className="h-full overflow-y-auto bg-[#f7f8fa] text-slate-900 antialiased" style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
      <Header g={g} trying={trying} setTrying={setTrying} />
      <main className="mx-auto max-w-[820px] space-y-4 px-5 py-5">
        {trying ? (
          <TryIt g={g} />
        ) : (
          <>
            <Numbers g={g} />
            <AttackBanner g={g} />
            <Stage g={g} />
            <History g={g} />
          </>
        )}
      </main>
      <RecordDrawer g={g} />
      <Finale g={g} />
    </div>
    </OpenTry.Provider>
  );
}
