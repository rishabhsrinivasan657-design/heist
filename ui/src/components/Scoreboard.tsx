import { motion } from "framer-motion";
import type { Game } from "../store";
import { money } from "../store";
import { useAnimatedNumber } from "../ui";

function Stat({
  icon,
  label,
  value,
  tone,
  isMoney = true,
  pulse = false,
}: {
  icon: string;
  label: string;
  value: number;
  tone: "red" | "blue" | "green" | "amber";
  isMoney?: boolean;
  pulse?: boolean;
}) {
  const v = useAnimatedNumber(value);
  const c = {
    red: "text-red-400 border-red-500/30 from-red-500/15",
    blue: "text-blue-400 border-blue-500/30 from-blue-500/15",
    green: "text-emerald-400 border-emerald-500/30 from-emerald-500/15",
    amber: "text-amber-300 border-amber-400/40 from-amber-500/15",
  }[tone];
  return (
    <div className={`relative min-w-0 flex-1 rounded-2xl border bg-gradient-to-b to-transparent px-4 py-3 ${c} ${pulse ? "pulse-amber" : ""}`}>
      <div className="flex items-center gap-2 whitespace-nowrap text-[13px] font-bold uppercase tracking-[0.1em] text-slate-300">
        <span className="text-lg">{icon}</span>
        {label}
      </div>
      <div className={`tnum mt-1 text-[40px] font-black leading-none tracking-tight ${c.split(" ")[0]}`}>
        {isMoney ? money(v) : Math.round(v)}
      </div>
    </div>
  );
}

export function Scoreboard({ g }: { g: Game }) {
  const s = g.state;
  const total = s?.total ?? { stolen: 0, blocked: 0, legitPaid: 0, legitBlocked: 0, escalated: 0 };
  const waiting = g.escalations.length + g.proposedLessons.length;
  const running = s?.status === "running" || s?.status === "awaiting_human";
  const round = s?.round ?? 0;
  const over = g.mode === "mock" && round >= 3 && s?.status === "round_complete";
  const statusLabel =
    s?.status === "running" ? "Battle in progress" : s?.status === "awaiting_human" ? "Waiting on human" : s?.status === "round_complete" ? "Round complete" : "Ready";

  return (
    <header className="flex items-stretch gap-3 px-6 pt-5">
      <div className="flex w-[215px] shrink-0 flex-col justify-center">
        <div className="flex items-center gap-3">
          <span className="text-[40px] font-black tracking-tight text-white">
            HEIST<span className="text-red-500">.</span>
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-bold tracking-widest ${
              g.mode === "mock"
                ? "border-slate-500/40 text-slate-400"
                : g.connected
                  ? "border-emerald-500/50 text-emerald-400"
                  : "border-red-500/50 text-red-400"
            }`}
            title={g.mode === "mock" ? "Scripted mock stream" : "Live server"}
          >
            {g.mode === "mock" ? "DEMO" : g.connected ? "● LIVE" : "○ OFFLINE"}
          </span>
        </div>
        <div className="text-[13px] leading-snug text-slate-400">
          A criminal AI attacks. Your finance AI learns.
        </div>
      </div>

      <Stat icon="🔴" label="Stolen" value={total.stolen} tone="red" />
      <Stat icon="🔵" label="Blocked" value={total.blocked} tone="blue" />
      <Stat icon="✅" label="Real bills paid" value={total.legitPaid} tone="green" />
      <Stat icon="🙋" label="Waiting on you" value={waiting} tone="amber" isMoney={false} pulse={waiting > 0} />

      <div className="flex w-[230px] shrink-0 flex-col justify-between gap-2">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-slate-400">Round</div>
            <div className="flex items-baseline gap-1.5">
              <motion.span key={round} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="tnum text-[40px] font-black leading-none text-white">
                {round}
              </motion.span>
              <span className="text-lg font-bold text-slate-500">/ 3</span>
            </div>
          </div>
          <div className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-slate-300">
            <span className={`h-2 w-2 rounded-full ${running ? "animate-pulse bg-red-500" : "bg-slate-500"}`} />
            {statusLabel}
          </div>
        </div>
        <div className="flex gap-2">
          {s?.stepMode && s.awaitingNext ? (
            <button
              onClick={g.next}
              disabled={g.busy}
              className="flex-1 rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 px-3 py-2.5 text-[15px] font-bold text-white shadow-lg shadow-blue-900/40 transition hover:from-blue-400 hover:to-blue-500"
            >
              ▶ Next bill
            </button>
          ) : (
          <button
            onClick={g.startRound}
            disabled={running || g.busy || over}
            className="flex-1 rounded-xl bg-gradient-to-b from-red-500 to-red-600 px-3 py-2.5 text-[15px] font-bold text-white shadow-lg shadow-red-900/40 transition hover:from-red-400 hover:to-red-500 disabled:pointer-events-none disabled:from-slate-700 disabled:to-slate-800 disabled:text-slate-400 disabled:shadow-none"
          >
            {over ? "🏁 Heist foiled" : `▶ Start Round ${round + 1}`}
          </button>
          )}
          <button
            onClick={g.reset}
            disabled={g.busy}
            className="rounded-xl border border-white/15 px-3 py-2.5 text-[14px] font-semibold text-slate-300 transition hover:bg-white/10"
          >
            Reset
          </button>
        </div>
      </div>
    </header>
  );
}
