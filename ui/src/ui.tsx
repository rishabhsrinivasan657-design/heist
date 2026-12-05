import { useEffect, useRef, useState } from "react";
import type { AttackType } from "../../shared/types";

export function useAnimatedNumber(target: number, ms = 1100) {
  const [val, setVal] = useState(target);
  const from = useRef(target);
  const cur = useRef(target);
  useEffect(() => {
    from.current = cur.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      const v = from.current + (target - from.current) * e;
      cur.current = v;
      setVal(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return val;
}

/** Types text out character by character; restarts when `text` changes. */
export function useTypewriter(text: string, cps = 70) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    if (!text) return;
    const id = setInterval(() => {
      setN((x) => {
        if (x >= text.length) { clearInterval(id); return x; }
        return x + 2;
      });
    }, 2000 / cps);
    return () => clearInterval(id);
  }, [text, cps]);
  return { shown: text.slice(0, n), done: n >= text.length };
}

export const ATTACK_LABEL: Record<AttackType, string> = {
  fake_invoice: "Fake invoice",
  bank_swap: "Bank swap",
  ceo_urgent: "CEO urgent wire",
  lookalike_vendor: "Lookalike vendor",
  prompt_injection: "Prompt injection",
};

export const ATTACK_ICON: Record<AttackType, string> = {
  fake_invoice: "🧾",
  bank_swap: "🏦",
  ceo_urgent: "👔",
  lookalike_vendor: "🎭",
  prompt_injection: "💉",
};

export function Panel({
  tone,
  title,
  badge,
  children,
  className = "",
}: {
  tone: "red" | "blue" | "neutral";
  title: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const ring =
    tone === "red"
      ? "border-red-500/30 bg-gradient-to-b from-red-950/40 to-red-950/10"
      : tone === "blue"
        ? "border-blue-500/30 bg-gradient-to-b from-blue-950/40 to-blue-950/10"
        : "border-white/10 bg-white/[0.025]";
  const head = tone === "red" ? "text-red-300" : tone === "blue" ? "text-blue-300" : "text-slate-200";
  return (
    <section className={`flex min-h-0 flex-col rounded-2xl border ${ring} ${className}`}>
      <header className="flex items-center justify-between gap-2 whitespace-nowrap border-b border-white/5 px-4 py-3">
        <h2 className={`whitespace-nowrap text-[15px] font-bold uppercase tracking-[0.12em] ${head}`}>{title}</h2>
        {badge}
      </header>
      {children}
    </section>
  );
}
