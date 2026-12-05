import { motion } from "framer-motion";
import type { Game } from "../store";
import { money } from "../store";

const H = 92;

export function RoundChart({ g }: { g: Game }) {
  const rounds = g.perRound;
  const slots = Math.max(3, rounds.length);
  const max = Math.max(1, ...rounds.map((r) => Math.max(r.score.stolen, r.score.blocked)));
  const totalLegit = g.state?.total.legitPaid ?? 0;
  const falsePos = g.state?.total.legitBlocked ?? 0;
  const first = rounds[0]?.score.stolen ?? 0;
  const last = rounds[rounds.length - 1]?.score.stolen ?? 0;
  const drop = rounds.length > 1 && first > 0 ? Math.round((1 - last / first) * 100) : null;

  return (
    <footer className="mx-6 mb-5 flex items-end gap-8 rounded-2xl border border-white/10 bg-white/[0.025] px-6 py-3">
      <div className="w-[220px] shrink-0 self-center">
        <div className="text-[13px] font-bold uppercase tracking-[0.16em] text-slate-300">$ stolen per round</div>
        <div className="mt-1 flex gap-3 text-[12px] text-slate-400">
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-red-500" />Stolen</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-blue-500" />Blocked</span>
        </div>
        {drop !== null && (
          <motion.div key={drop} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-1.5 text-[22px] font-black text-emerald-400">
            ↓ {drop}% <span className="text-[13px] font-semibold text-slate-400">since round 1</span>
          </motion.div>
        )}
      </div>

      <div className="flex flex-1 items-end justify-around">
        {Array.from({ length: slots }, (_, i) => {
          const r = rounds[i];
          const st = r?.score.stolen ?? 0;
          const bl = r?.score.blocked ?? 0;
          return (
            <div key={i} className="flex flex-col items-center">
              <div className="flex items-end gap-1.5" style={{ height: H + 20 }}>
                {[{ v: st, c: "bg-gradient-to-t from-red-700 to-red-400", t: "text-red-300" }, { v: bl, c: "bg-gradient-to-t from-blue-700 to-blue-400", t: "text-blue-300" }].map((b, j) => (
                  <div key={j} className="flex w-[64px] flex-col items-center justify-end">
                    <span className={`tnum mb-0.5 text-[13px] font-bold ${b.t} ${r ? "" : "opacity-0"}`}>
                      {b.v >= 1000 ? `$${(b.v / 1000).toFixed(1)}k` : money(b.v)}
                    </span>
                    <motion.div
                      className={`w-full rounded-t-md ${r ? b.c : "bg-white/5"}`}
                      initial={false}
                      animate={{ height: r ? Math.max(3, (b.v / max) * H) : 3 }}
                      transition={{ type: "spring", stiffness: 120, damping: 20 }}
                    />
                  </div>
                ))}
              </div>
              <div className={`mt-1 text-[13px] font-bold ${r ? "text-slate-200" : "text-slate-600"}`}>Round {i + 1}</div>
            </div>
          );
        })}
      </div>

      <div className="w-[220px] shrink-0 self-center text-right">
        <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-slate-400">Real bills paid</div>
        <div className="tnum text-[26px] font-black text-emerald-400">{money(totalLegit)}</div>
        <div className="text-[12px] text-slate-500">False positives: {money(falsePos)}</div>
      </div>
    </footer>
  );
}
