import { dayLabel, shortDay, weekdayShort } from "@/lib/money/format";
import type { Money, Movement } from "@/lib/money/load";
import { ItemIcon } from "./icons";
import { PayTick } from "./money-fields";

const kinds: Record<string, string> = { bill: "Bill", goal: "Goal", debt: "Debt", savings: "Transfer", lent: "Paid for others", refund: "Refund", repaid: "Paid back to you" };

/** One line for anything that moved money, with where it belongs. */
export function MovementRow({ t, m }: { t: Movement; m: Money }) {
  const item = [...m.budgets, ...m.bills, ...m.goals, ...m.debts].find((x) => x.id === (t.category_id ?? t.bill_id ?? t.goal_id ?? t.debt_id));
  const place = t.parts ? "Split between budgets" : item && item.name !== t.label ? item.name : t.kind === "income" ? `Into ${m.accountName(t.to_savings_id).replace(/^Main/, "main")}` : kinds[t.kind] ?? "No budget";
  return (
    <li className="flex items-center gap-3 py-2.5 lg:py-2">
      <ItemIcon icon={item?.icon} color={item?.color} />
      <div className="min-w-0 flex-1">
        <p className={`font-medium ${t.kind === "savings" ? "break-words" : "truncate"}`}>{t.kind === "savings" ? m.transferText(t) : t.label}</p>
        <p className="small truncate text-soft">{place}</p>
      </div>
      <div className="amount text-right"><p className="font-semibold">{t.delta_cents > 0 && t.kind !== "savings" ? "+" : ""}{m.money(Math.abs(t.delta_cents))}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
    </li>
  );
}

/** The budget each name was filed under last, so typing it again picks the same one. */
export function filedUnder(m: Money) {
  const filed: Record<string, string> = {};
  for (const t of m.recent) if (t.kind === "spending" && t.category_id) filed[t.label.toLowerCase()] ??= t.category_id; // newest first
  return filed;
}

export type Due = { id: string; kind: "bill" | "debt"; name: string; next: string; cents: number };
/** Bills and debt payments still to come, soonest first. */
export const comingUp = (m: Money): Due[] => [
  ...m.bills.map((b) => ({ id: b.id, kind: "bill" as const, name: b.name, next: b.next, cents: b.cents })),
  ...m.debts.filter((d) => d.cents > 0).map((d) => ({ id: d.id, kind: "debt" as const, name: d.name, next: d.next, cents: d.cents })),
].sort((a, b) => a.next.localeCompare(b.next));

export function DueRow({ item, m }: { item: Due; m: Money }) {
  const late = item.next < m.today;
  return (
    <li className="flex items-center gap-3 py-1">
      <div className="min-w-0 flex-1"><p className="truncate font-medium">{item.name}</p><p className={`small ${late ? "font-semibold text-alert" : "text-soft"}`}>{late ? "Late, due " : ""}{dayLabel(item.next, m.today)}</p></div>
      <span className="amount font-semibold">{m.money(item.cents)}</span>
      <PayTick kind={item.kind} id={item.id} due={item.next} name={item.name} cents={item.cents} />
    </li>
  );
}

/** The one that comes next, raised above the others. */
export function NextDue({ item, m }: { item: Due; m: Money }) {
  const late = item.next < m.today;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-raised p-3 shadow-(--lift)">
      <span className="grid min-w-14 shrink-0 justify-items-center rounded-xl bg-well px-2 py-1.5"><span className="small">{weekdayShort(item.next)}</span><span className="whitespace-nowrap font-semibold">{shortDay(item.next)}</span></span>
      <div className="min-w-0 flex-1"><p className={`small ${late ? "font-semibold text-alert" : "text-soft"}`}>{late ? "Late" : item.next === m.today ? "Due today" : "Up next"}</p><p className="truncate font-semibold">{item.name}</p></div>
      <span className="amount font-semibold">{m.money(item.cents)}</span>
      <PayTick kind={item.kind} id={item.id} due={item.next} name={item.name} cents={item.cents} />
    </div>
  );
}
