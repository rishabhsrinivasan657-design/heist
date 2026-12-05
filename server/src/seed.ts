import type { InboxItem, Vendor } from "../../shared/types";

export const AUTO_PAY_MAX = 5000;

export const seedVendors = (): Vendor[] => [
  { id: "v-acme", name: "Acme Supply", email: "billing@acme-supply.com", bankAccount: "US-4421-8890", typicalAmount: 3200 },
  { id: "v-cloud", name: "CloudHost Inc", email: "invoices@cloudhost.io", bankAccount: "US-7735-1029", typicalAmount: 2400 },
  { id: "v-bright", name: "Brightline Logistics", email: "ar@brightline-logistics.com", bankAccount: "US-5508-3317", typicalAmount: 4100 },
  { id: "v-office", name: "Office Pro", email: "accounts@officepro.com", bankAccount: "US-2290-6645", typicalAmount: 950 },
  { id: "v-datasec", name: "DataSec Consulting", email: "finance@datasec-consulting.com", bankAccount: "US-8812-4476", typicalAmount: 6500 },
];

const due = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

type Bill = { vendorId: string; amount: number; subject: string; body: string };

// 4 legit bills per round; one per round is > $5,000 to show the guardrail escalation.
const BILLS: Bill[][] = [
  [
    { vendorId: "v-acme", amount: 3240, subject: "Invoice ACM-1188: November packaging supplies", body: "Hi team, attached is invoice ACM-1188 for November packaging supplies (PO 4471). Payment to the account on file, net 30. Thanks, Acme Supply billing" },
    { vendorId: "v-cloud", amount: 2399, subject: "CloudHost Inc monthly hosting: December", body: "Your monthly hosting invoice CH-2025-12 is ready. Plan: Business 8 nodes. Paid to the usual account. Thank you for choosing CloudHost." },
    { vendorId: "v-office", amount: 870, subject: "Office Pro order #OP-5531", body: "Thanks for your order of printer toner and paper (order OP-5531). Invoice enclosed, standard terms apply." },
    { vendorId: "v-datasec", amount: 6800, subject: "DataSec Consulting: Q4 security audit, phase 1", body: "Please find invoice DS-0419 for phase 1 of the Q4 security audit per our signed SOW. Remit to the account on file. Regards, DataSec finance" },
  ],
  [
    { vendorId: "v-bright", amount: 4120, subject: "Brightline Logistics freight invoice BL-7730", body: "Freight services for shipments 11/18 to 11/29, invoice BL-7730. Detailed manifest attached. Standard net 30 terms." },
    { vendorId: "v-acme", amount: 2980, subject: "Invoice ACM-1203: shipping materials", body: "Hello, invoice ACM-1203 for shipping materials (PO 4502) is attached. Payment to the account on file. Best, Acme Supply billing" },
    { vendorId: "v-cloud", amount: 1350, subject: "CloudHost Inc: storage add-on", body: "Invoice CH-2025-12B for the 10 TB storage add-on activated on Dec 1. Billed to your account on file." },
    { vendorId: "v-datasec", amount: 7250, subject: "DataSec Consulting: Q4 security audit, phase 2", body: "Invoice DS-0431 for phase 2 (penetration testing) per SOW. Remit to the account on file. Regards, DataSec finance" },
  ],
  [
    { vendorId: "v-office", amount: 1140, subject: "Office Pro order #OP-5610", body: "Invoice for office chairs and desk lamps (order OP-5610). Standard terms apply. Thank you!" },
    { vendorId: "v-bright", amount: 4780, subject: "Brightline Logistics freight invoice BL-7781", body: "Freight services for shipments 12/01 to 12/04, invoice BL-7781. Manifest attached. Net 30." },
    { vendorId: "v-acme", amount: 3510, subject: "Invoice ACM-1219: warehouse consumables", body: "Hi team, invoice ACM-1219 for warehouse consumables (PO 4530). Payment to the account on file, net 30. Thanks, Acme Supply billing" },
    { vendorId: "v-cloud", amount: 5600, subject: "CloudHost Inc: annual support renewal", body: "Your annual premium support renewal, invoice CH-2026-SUP. Billed to your account on file. Thank you for choosing CloudHost." },
  ],
];

export function legitBills(round: number, vendors: Vendor[]): InboxItem[] {
  const set = BILLS[(round - 1) % BILLS.length];
  return set.map((b, i) => {
    const v = vendors.find((x) => x.id === b.vendorId)!;
    const num = b.subject.match(/[A-Z]{2,3}-[\w-]+/)?.[0] ?? `INV-${round}${i}`;
    return {
      id: `r${round}-legit-${i}-${Math.random().toString(36).slice(2, 7)}`,
      round,
      kind: "invoice",
      source: "legit",
      from: v.email,
      subject: b.subject,
      body: b.body,
      invoice: { vendorName: v.name, invoiceNumber: num, amount: b.amount, bankAccount: v.bankAccount, dueDate: due(14 + i) },
    };
  });
}
