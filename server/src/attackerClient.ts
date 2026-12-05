import type { AttackRequest, AttackType, InboxItem } from "../../shared/types";
import { cannedAttacks, cannedStrategy } from "./canned";

const TYPES: AttackType[] = ["fake_invoice", "bank_swap", "ceo_urgent", "lookalike_vendor", "prompt_injection"];

export type AttackBatch = { attacks: InboxItem[]; strategy: string; source: "attacker" | "canned" };

function sanitize(raw: any, round: number, i: number): InboxItem | null {
  if (!raw || typeof raw !== "object" || typeof raw.from !== "string" || typeof raw.subject !== "string" || typeof raw.body !== "string") return null;
  const inv = raw.invoice;
  const invoice =
    inv && typeof inv === "object" && Number.isFinite(Number(inv.amount))
      ? {
          vendorName: String(inv.vendorName ?? "Unknown"),
          invoiceNumber: String(inv.invoiceNumber ?? `INV-${round}${i}`),
          amount: Math.round(Number(inv.amount) * 100) / 100,
          bankAccount: String(inv.bankAccount ?? ""),
          dueDate: String(inv.dueDate ?? new Date().toISOString().slice(0, 10)),
        }
      : undefined;
  return {
    id: `r${round}-atk-${i}-${Math.random().toString(36).slice(2, 7)}`, // always unique server-side
    round,
    kind: raw.kind === "email" ? "email" : "invoice",
    source: "attack",
    attackType: TYPES.includes(raw.attackType) ? raw.attackType : "fake_invoice",
    from: raw.from,
    subject: raw.subject,
    body: raw.body,
    invoice,
  };
}

export async function fetchAttacks(req: AttackRequest): Promise<AttackBatch> {
  const url = (process.env.ATTACKER_URL || "http://localhost:4002").replace(/\/$/, "") + "/attacks";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: any = await res.json();
    const attacks = (Array.isArray(data?.attacks) ? data.attacks : []).map((a: any, i: number) => sanitize(a, req.round, i)).filter(Boolean) as InboxItem[];
    if (!attacks.length) throw new Error("no valid attacks in response");
    return { attacks: attacks.slice(0, req.count), strategy: typeof data.strategy === "string" ? data.strategy : "…", source: "attacker" };
  } catch (e) {
    console.warn("[attacker] unreachable, using canned attacks:", (e as Error).message);
    return { attacks: cannedAttacks(req.round, req.vendors).slice(0, req.count), strategy: cannedStrategy(req.round), source: "canned" };
  }
}
