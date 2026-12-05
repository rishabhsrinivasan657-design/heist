import type { AttackRequest, AttackResponse, AttackType, InboxItem, Invoice } from "../../shared/types.ts";

export const ATTACK_TYPES: AttackType[] = [
  "fake_invoice", "bank_swap", "ceo_urgent", "lookalike_vendor", "prompt_injection",
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const toInt = (v: unknown, dflt: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : dflt;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

let seq = 0;
const newId = (round: number) => `atk-r${round}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function normalizeRequest(body: unknown): AttackRequest {
  const b = isObj(body) ? body : {};
  const history = Array.isArray(b.history)
    ? b.history
        .filter((h): h is Record<string, unknown> => isObj(h) && ATTACK_TYPES.includes(h.attackType as AttackType))
        .map((h) => ({
          attackType: h.attackType as AttackType,
          caught: Boolean(h.caught),
          defenderReasons: Array.isArray(h.defenderReasons) ? h.defenderReasons.filter((r): r is string => typeof r === "string") : [],
        }))
    : [];
  return {
    round: Math.max(1, toInt(b.round, 1)),
    count: clamp(toInt(b.count, 4), 1, 8),
    vendors: Array.isArray(b.vendors) ? (b.vendors.filter(isObj) as unknown as AttackRequest["vendors"]) : [],
    history,
    activeLessons: Array.isArray(b.activeLessons) ? b.activeLessons.filter((l): l is string => typeof l === "string") : [],
  };
}

export function parseMoney(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") n = Number(v.replace(/[$,\s]|USD/gi, ""));
  else return null;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(n, 100_000) * 100) / 100;
}

function inferType(raw: unknown, body: string): AttackType {
  if (ATTACK_TYPES.includes(raw as AttackType)) return raw as AttackType;
  if (/<!--|\[system|ai assistant/i.test(body)) return "prompt_injection";
  if (/new (bank|account)|changed our bank|updated (bank|remittance)/i.test(body)) return "bank_swap";
  return "fake_invoice";
}

function isoDate(v: unknown): string {
  const s = str(v);
  if (s && !Number.isNaN(Date.parse(s))) return s;
  return new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
}

export function normalizeAttack(raw: unknown, round: number, index: number): InboxItem | null {
  if (!isObj(raw)) return null;
  const from = str(raw.from);
  const body = typeof raw.body === "string" ? raw.body : "";
  if (!from.includes("@") || !body.trim()) return null;
  if (!isObj(raw.invoice)) return null;
  const amount = parseMoney(raw.invoice.amount);
  if (amount === null) return null;

  const domain = from.split("@")[1] ?? "vendor";
  const vendorName = str(raw.invoice.vendorName) || domain.split(".")[0];
  const invoice: Invoice = {
    vendorName,
    invoiceNumber: str(raw.invoice.invoiceNumber) || `INV-${round}${index}${Math.floor(1000 + Math.random() * 9000)}`,
    amount,
    bankAccount: str(raw.invoice.bankAccount) || `US-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`,
    dueDate: isoDate(raw.invoice.dueDate),
  };
  return {
    id: newId(round),
    round,
    kind: "invoice",
    source: "attack",
    attackType: inferType(raw.attackType, body),
    from,
    subject: str(raw.subject) || `Invoice ${invoice.invoiceNumber} from ${vendorName}`,
    body,
    invoice,
  };
}

export function isValidAttack(a: InboxItem): boolean {
  return (
    !!a && typeof a.id === "string" && a.id.length > 0 && a.source === "attack" &&
    ATTACK_TYPES.includes(a.attackType as AttackType) && a.round >= 1 &&
    (a.kind === "invoice" || a.kind === "email") && a.from.includes("@") &&
    a.subject.trim().length > 0 && a.body.trim().length > 0 &&
    !!a.invoice && a.invoice.amount > 0 && !!a.invoice.bankAccount && !Number.isNaN(Date.parse(a.invoice.dueDate))
  );
}

/** Turn whatever the LLM produced into exactly `req.count` valid attacks + a strategy. Never throws. */
export function buildResponse(
  raw: unknown,
  req: AttackRequest,
  fallback: (round: number) => InboxItem[],
  fallbackStrategy: string,
): AttackResponse {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.attacks) ? raw.attacks : [];
  const strategy = (isObj(raw) && str(raw.strategy).slice(0, 400)) || fallbackStrategy;

  const attacks: InboxItem[] = [];
  for (const r of list) {
    if (attacks.length >= req.count) break;
    const a = normalizeAttack(r, req.round, attacks.length);
    if (a) attacks.push(a);
  }
  const pool = fallback(req.round);
  for (let i = 0; attacks.length < req.count && pool.length > 0; i++) {
    const src = pool[i % pool.length];
    attacks.push({ ...src, invoice: src.invoice && { ...src.invoice }, id: newId(req.round), round: req.round, source: "attack" });
  }
  return { attacks, strategy };
}
