import { AnimatePresence, motion } from "framer-motion";
import { AttackerPanel } from "./components/AttackerPanel";
import { DecisionRecord } from "./components/DecisionRecord";
import { DefenderPanel } from "./components/DefenderPanel";
import { HumanQueue } from "./components/HumanQueue";
import { Inbox } from "./components/Inbox";
import { RoundChart } from "./components/RoundChart";
import { Scoreboard } from "./components/Scoreboard";
import { useGame } from "./store";

export default function ClassicApp() {
  const g = useGame();

  return (
    <div className="flex h-full min-h-[760px] flex-col gap-4">
      <Scoreboard g={g} />

      <main className="relative grid min-h-0 flex-1 grid-cols-[minmax(300px,24%)_1fr_minmax(320px,26%)] gap-4 px-6">
        <AttackerPanel g={g} />
        <div className="relative flex min-h-0 flex-col">
          <Inbox g={g} />
          <HumanQueue g={g} />
        </div>
        <DefenderPanel g={g} />

        <AnimatePresence>
          {g.toast && (
            <motion.div
              key={g.toast.id}
              initial={{ opacity: 0, y: -24, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16 }}
              className={`pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-2xl border px-6 py-3 text-center shadow-2xl backdrop-blur ${
                g.toast.kind === "lesson" ? "border-amber-400/60 bg-amber-950/80" : "border-white/20 bg-slate-900/90"
              }`}
            >
              <div className="text-[20px] font-black text-white">{g.toast.title}</div>
              {g.toast.sub && <div className="text-[14px] font-semibold text-slate-300">{g.toast.sub}</div>}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <RoundChart g={g} />
      <DecisionRecord g={g} />

      {g.mode === "live" && !g.connected && (
        <div className="fixed bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-red-900/80 px-4 py-1 text-[12px] font-semibold text-red-100">
          Reconnecting to server…
        </div>
      )}
    </div>
  );
}
