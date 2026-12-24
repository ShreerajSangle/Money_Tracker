import { addDays, addMonths, daysBetween, paydayAfter, paydaysIn, type Day, type PaySchedule } from "./dates";

export type Cadence = "weekly" | "monthly" | "yearly" | "once";
/** Where a bill that comes only once goes after it is paid. */
export const NEVER: Day = "9999-12-31";
/** A repeating payment. `lastDue` is the latest due date already paid, taken from the ledger. */
export type Repeating = { id: string; name: string; cents: number; cadence: Cadence; firstDue: Day; lastDue: Day | null };

/** Counted from the first date each time, so a bill on the 31st returns to the 31st after February. */
export function dueDate(b: Pick<Repeating, "cadence" | "firstDue">, n: number): Day {
  if (b.cadence === "once") return n > 0 ? NEVER : addMonths(b.firstDue, n);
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
export function heldFor(b: Repeating, today: Day, pay: PaySchedule): number {
  const nextPayday = paydayAfter(today, pay);
  const owed = duesBefore(b, nextPayday).length;
  const n = firstUnpaid(b) + owed;
  const from = dueDate(b, n - 1), to = dueDate(b, n);
  if (to === NEVER) return owed * b.cents;
  const paydays = paydaysIn(from, to, pay);
  const passed = from > today ? 0 : paydaysIn(from, addDays(today, 1), pay);
  // Paid early: nothing is held until the next stretch begins.
  const part = paydays ? Math.ceil((b.cents * Math.min(passed, paydays)) / paydays) : 0;
  return owed * b.cents + part;
}

export type Goal = { id: string; name: string; targetCents: number; weeklyCents: number; savedCents: number; savedThisWeekCents: number };
/** `weeks` is how many weeks, this one included, the money in the bank has to last. */
export const goalStillToFund = (g: Goal, weeks = 1) =>
  Math.min(Math.max(0, g.targetCents - g.savedCents), Math.max(0, g.weeklyCents - Math.max(0, g.savedThisWeekCents)) + g.weeklyCents * (weeks - 1));

/** Next debt payment, never more than what is still owed. */
export const debtPayment = (d: { paymentCents: number; owedCents: number }) => Math.min(d.paymentCents, Math.max(0, d.owedCents));

export type Held = { name: string; cents: number; due: Day };
export type SafeInput = { balanceCents: number; cushionCents: number; bills: Held[]; debts: Held[]; goalsCents: number; today: Day; nextPayday: Day };

export function safeToSpend({ balanceCents, cushionCents, bills, debts, goalsCents, today, nextPayday }: SafeInput) {
  const sum = (list: Held[]) => list.reduce((n, h) => n + h.cents, 0);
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

/** Which account a transfer left and which it reached. Null is the main account. */
export function transferOf(t: { delta_cents: number; savings_id: string | null; to_savings_id: string | null }): { from: string | null; to: string | null } {
  return t.delta_cents < 0 ? { from: null, to: t.savings_id } : { from: t.savings_id, to: t.to_savings_id };
}

/** Uses what is in each savings account for the items that draw on it, earliest date first. Returns what is still needed from the bank. */
export function afterSavings<T extends { cents: number; day: Day; savingsId: string | null }>(items: T[], balances: Map<string, number>): T[] {
  const left = new Map(balances);
  return [...items].sort((a, b) => a.day.localeCompare(b.day)).map((item) => {
    const covered = item.savingsId ? Math.min(item.cents, Math.max(0, left.get(item.savingsId) ?? 0)) : 0;
    if (item.savingsId) left.set(item.savingsId, (left.get(item.savingsId) ?? 0) - covered);
    return { ...item, cents: item.cents - covered };
  });
}

/** One person's equal share of a cost, and the rest, which always add up to the whole. */
export function shareOf(totalCents: number, people: number) {
  const share = Math.round(totalCents / people);
  return { share, rest: totalCents - share };
}

/** One budget's piece of a payment. */
export type Part = { category_id: string | null; cents: number };
/** The same pieces, in proportion, adding up to exactly `to`. For a shared cost, only a person's own part counts. */
export function scaleParts(parts: Part[], to: number): Part[] {
  const whole = parts.reduce((n, p) => n + p.cents, 0);
  let placed = 0, given = 0;
  return parts.map((p) => {
    placed += p.cents;
    const cents = Math.round((placed * to) / whole) - given;
    given += cents;
    return { ...p, cents };
  }).filter((p) => p.cents > 0);
}

/** Where spending will end up if it goes on at the same rate. Days before the first record don't count. */
export function pace({ limitCents, spentCents, start, end, today, openedOn }: { limitCents: number; spentCents: number; start: Day; end: Day; today: Day; openedOn: Day }) {
  const days = daysBetween(start, end), gone = daysBetween(start, today) + 1;
  const counted = daysBetween(openedOn > start ? openedOn : start, today) + 1;
  const planOn = (day: Day) => Math.round((limitCents * (daysBetween(start, day) + 1)) / days);
  return { days, gone, left: days - gone, planOn, endCents: spentCents + Math.round((spentCents / counted) * (days - gone)) };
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
