import { addDays, addMonths, daysBetween, paydaysIn, weekStart, type Day } from "./dates";

export type Cadence = "weekly" | "monthly" | "yearly";
/** A repeating payment. `lastDue` is the latest due date already paid, taken from the ledger. */
export type Repeating = { id: string; name: string; cents: number; cadence: Cadence; firstDue: Day; lastDue: Day | null };

/** Counted from the first date each time, so a bill on the 31st returns to the 31st after February. */
export function dueDate(b: Pick<Repeating, "cadence" | "firstDue">, n: number): Day {
  if (b.cadence === "weekly") return addDays(b.firstDue, 7 * n);
  return addMonths(b.firstDue, b.cadence === "yearly" ? 12 * n : n);
}

/** Which due date is the first unpaid one. */
function firstUnpaid(b: Repeating) {
  let n = 0;
  while (b.lastDue && dueDate(b, n) <= b.lastDue) n++;
  return n;
}
export const nextDue = (b: Repeating) => dueDate(b, firstUnpaid(b));

/** Every due date from the next unpaid one until `until`, not included. */
export function duesBefore(b: Repeating, until: Day): Day[] {
  const dues: Day[] = [];
  for (let n = firstUnpaid(b); dueDate(b, n) < until; n++) dues.push(dueDate(b, n));
  return dues;
}

/**
 * What to hold back today. The amount is split evenly over the paydays between two due dates,
 * so it is all there by the last payday before it's due. Cents round up.
 * Unpaid dates that have passed, or fall before the next payday, are held in full.
 */
export function heldFor(b: Repeating, today: Day, payday: number): number {
  const nextPayday = addDays(weekStart(today, payday), 7);
  const owed = duesBefore(b, nextPayday).length;
  const n = firstUnpaid(b) + owed;
  const from = dueDate(b, n - 1), to = dueDate(b, n);
  const paydays = paydaysIn(from, to, payday);
  const passed = from > today ? 0 : paydaysIn(from, addDays(today, 1), payday);
  // Paid early: nothing is held until the next stretch begins.
  const part = paydays ? Math.ceil((b.cents * Math.min(passed, paydays)) / paydays) : 0;
  return owed * b.cents + part;
}

export type Goal = { id: string; name: string; targetCents: number; weeklyCents: number; savedCents: number; savedThisWeekCents: number };
export const goalStillToFund = (g: Goal) =>
  Math.min(Math.max(0, g.targetCents - g.savedCents), Math.max(0, g.weeklyCents - Math.max(0, g.savedThisWeekCents)));

/** Next debt payment, never more than what is still owed. */
export const debtPayment = (d: { paymentCents: number; owedCents: number }) => Math.min(d.paymentCents, Math.max(0, d.owedCents));

export type Held = { name: string; cents: number; due: Day };
export type SafeInput = { balanceCents: number; cushionCents: number; bills: Held[]; debts: Held[]; goalsCents: number; today: Day; payday: number };

export function safeToSpend({ balanceCents, cushionCents, bills, debts, goalsCents, today, payday }: SafeInput) {
  const sum = (list: Held[]) => list.reduce((n, h) => n + h.cents, 0);
  const nextPayday = addDays(weekStart(today, payday), 7);
  const days = daysBetween(today, nextPayday);
  const billsCents = sum(bills), debtsCents = sum(debts);
  const leftCents = balanceCents - billsCents - goalsCents - debtsCents - cushionCents;
  let cause: string | null = null;
  if (leftCents < 0) {
    // Cover things in the order they fall due. The first that doesn't fit is the cause.
    let room = balanceCents;
    const queue = [...[...bills, ...debts].sort((a, b) => a.due.localeCompare(b.due)), { name: "your goals", cents: goalsCents }, { name: "your cushion", cents: cushionCents }];
    cause = queue.find((h) => h.cents > 0 && (room -= h.cents) < 0)?.name ?? "your balance";
  }
  return {
    leftCents, billsCents, goalsCents, debtsCents, nextPayday, days, cause,
    safeCents: Math.max(0, leftCents), missingCents: Math.max(0, -leftCents),
    perDayCents: Math.floor(Math.max(0, leftCents) / days),
  };
}

export type Point = { day: Day; cents: number };
/** End-of-day balances to come. `changes` holds the bills, debt payments and typical pay by date. */
export function forecast(balanceCents: number, today: Day, until: Day, changes: { day: Day; cents: number }[]): Point[] {
  const points: Point[] = [{ day: today, cents: balanceCents }];
  for (let day = addDays(today, 1); day <= until; day = addDays(day, 1)) {
    // Anything overdue is expected tomorrow.
    const moved = changes.filter((c) => c.day === day || (c.day <= today && day === addDays(today, 1)));
    points.push({ day, cents: points.at(-1)!.cents + moved.reduce((n, c) => n + c.cents, 0) });
  }
  return points;
}
/** The closing balance on each past day, worked back from today's balance. */
export function history(balanceCents: number, from: Day, today: Day, moves: { day: Day; cents: number }[]): Point[] {
  const points: Point[] = [];
  let cents = balanceCents;
  for (let day = today; day >= from; day = addDays(day, -1)) {
    points.unshift({ day, cents });
    cents -= moves.filter((m) => m.day === day).reduce((n, m) => n + m.cents, 0);
  }
  return points;
}

/** Paydays until a goal is reached, or null when nothing is going in. */
export function paydaysToGoal(remainingCents: number, weeklyCents: number) {
  if (remainingCents <= 0) return 0;
  return weeklyCents > 0 ? Math.ceil(remainingCents / weeklyCents) : null;
}

/** Payments and interest until a debt is gone, or null when the payment doesn't cover the interest. */
export function payOff(owedCents: number, paymentCents: number, yearlyRate: number, cadence: "weekly" | "monthly") {
  const rate = yearlyRate / 100 / (cadence === "weekly" ? 52 : 12);
  let owed = owedCents, interest = 0;
  const balances = [owedCents];
  while (owed > 0) {
    const added = Math.round(owed * rate);
    if (paymentCents <= added || balances.length > 5200) return null;
    interest += added;
    owed = Math.max(0, owed + added - paymentCents);
    balances.push(owed);
  }
  return { payments: balances.length - 1, interestCents: interest, balances };
}
