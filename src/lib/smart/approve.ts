import { colorNames, starterBudgets } from "@/components/icon-names";
import { daysBetween, type Day } from "@/lib/money/dates";
import { dueDate, scaleParts, type Repeating } from "@/lib/money/plan";
import { categoryName, isNew, type Draft, type Entry } from "./entry";

type Bill = Repeating & { next: Day; color: string; icon: string };
export type Ledger = {
  budgets: { id: string; name: string; color: string }[]; bills: Bill[]; owed: { shared_id: string; label: string; owed_cents: number }[];
  accountName: (id: string | null) => string; paydayFor: (on: Day) => Day | null;
};
export type NewBudget = { id: string; name: string; icon: string; color: string; position: number };
export type Prepared = { draft: string; entry: Entry; rows: Record<string, unknown>[]; bill?: Record<string, unknown> };

/** How far from its due date a payment can be and still settle it. Further away, it is the bill but not that date. */
const reach = { weekly: 3, monthly: 15, yearly: 180, once: 3650 };
export const settles = (bill: Pick<Bill, "next" | "cadence">, on: Day) => Math.abs(daysBetween(on, bill.next)) <= reach[bill.cadence];

/**
 * Turns drafts that are ready into the rows to save. Works through them in date order and keeps count as it goes,
 * so two phone payments settle two due dates, and two repayments can't come to more than is owed.
 */
export function prepare(drafts: Draft[], ledger: Ledger, receiptFor: (d: Draft) => string | null, uuid: () => string): { entries: Prepared[]; budgets: NewBudget[]; refused: string[] } {
  const budgets: NewBudget[] = [], entries: Prepared[] = [], refused: string[] = [], bills = new Map(ledger.bills.map((b) => [b.id, { ...b }])), owed = new Map(ledger.owed.map((o) => [o.shared_id, o.owed_cents]));
  const place = (category: string | null) => {
    if (!isNew(category)) return category;
    const name = categoryName(category, [])!, made = [...ledger.budgets, ...budgets].find((b) => b.name.toLowerCase() === name.toLowerCase());
    if (made) return made.id;
    const usual = starterBudgets.find((b) => b.name === name), n = ledger.budgets.length + budgets.length;
    budgets.push({ id: uuid(), name, icon: usual?.icon ?? "circle", color: usual?.color ?? colorNames[n % colorNames.length], position: n + 1 });
    return budgets.at(-1)!.id;
  };

  for (const d of [...drafts].sort((a, b) => (a.entry.day ?? "").localeCompare(b.entry.day ?? ""))) {
    const e = d.entry, cents = e.cents, day = e.day;
    if (!e.kind || !cents || !day) { refused.push(d.id); continue; }
    const entry: Entry = { ...e, category: place(e.category), parts: e.parts?.map((p) => ({ ...p, category: place(p.category) })) ?? null };
    const id = uuid(), rows: Record<string, unknown>[] = [], receipt_path = e.kind === "transfer" || e.kind === "repaid" ? null : receiptFor(d);
    const pay = (kind: string, delta_cents: number, more: object = {}) => rows.push({ id, kind, delta_cents, label: e.label, occurred_on: day, items: e.items, receipt_path, ...more });
    // Paid in full for everyone: only their own share is spending, and the rest is lent until it comes back.
    const mine = e.share ? e.share.cents : cents, whole = e.share ? { total_cents: cents, people: e.share.people } : {};
    const lend = () => { if (e.share?.paidAll && cents > mine) rows.push({ id: uuid(), kind: "lent", delta_cents: mine - cents, label: e.label, shared_id: id, occurred_on: day }); };

    if (e.kind === "spending") {
      const pieces = entry.parts && scaleParts(entry.parts.map((p) => ({ category_id: p.category, cents: p.cents })), mine), split = pieces && pieces.length > 1;
      pay("spending", -mine, { ...whole, category_id: split ? null : pieces?.[0]?.category_id ?? entry.category, parts: split ? pieces : null });
      lend();
    } else if (e.kind === "refund") pay("refund", cents, { category_id: entry.category });
    else if (e.kind === "salary") pay("income", cents, { payday_on: ledger.paydayFor(day) });
    else if (e.kind === "income") pay("income", cents);
    else if (e.kind === "transfer") {
      const out = e.out !== false, name = ledger.accountName(e.account), main = ledger.accountName(null);
      pay("savings", out ? -cents : cents, { savings_id: e.account, label: out ? `${main} to ${name}` : `${name} to ${main}`, items: null });
    } else if (e.kind === "repaid") {
      const left = owed.get(e.shared ?? "") ?? 0;
      if (cents > left) { refused.push(d.id); continue; }
      owed.set(e.shared!, left - cents);
      pay("repaid", cents, { shared_id: e.shared, label: ledger.owed.find((o) => o.shared_id === e.shared)!.label, items: null });
    } else if (e.kind === "bill") {
      const bill = bills.get(e.bill ?? "");
      if (!bill) { refused.push(d.id); continue; }
      const pays = settles(bill, day);
      pay("bill", -mine, { ...whole, bill_id: bill.id, due_on: pays ? bill.next : null });
      lend();
      if (pays) { let n = 0; while (dueDate(bill, n) <= bill.next) n++; bill.lastDue = bill.next; bill.next = dueDate(bill, n); }
    } else {
      const known = bills.get(e.bill ?? ""), split = { amount_cents: mine, total_cents: e.share ? cents : null, people: e.share?.people ?? null, pays_all: !!e.share?.paidAll };
      const bill = known ? { id: known.id, name: known.name, icon: known.icon, color: known.color, cadence: known.cadence, first_due: known.firstDue, ...split }
        : { id: uuid(), name: e.label.slice(0, 60), icon: "receipt", color: colorNames[ledger.bills.length % colorNames.length], cadence: e.cadence ?? "once", first_due: day, ...split };
      entries.push({ draft: d.id, entry, rows, bill });
      continue;
    }
    entries.push({ draft: d.id, entry, rows });
  }
  return { entries, budgets, refused };
}
