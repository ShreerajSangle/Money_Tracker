import { addDays, paydaysBetween, type Day } from "./dates";
import type { Money } from "./load";
import { forecast, history } from "./plan";

/** Paydays from the next one until `until`, not included. None for pay that comes when it comes. */
export const paydaysAhead = (m: Money, until: Day): Day[] => (m.pay.cadence === "irregular" ? [] : paydaysBetween(m.nextPayday, until, m.pay).filter((day) => !m.answered.has(day)));

/** The main account from one day to another: what it held, what it should hold, and its lowest point ahead. */
export function bankView(m: Money, from: Day, until: Day) {
  const first = [from, m.openedOn].sort().at(-1)!, end = addDays(until, 1);
  // Bills, debt payments and typical pay. Everyday spending isn't guessed at.
  const changes = [...m.expected(end), ...paydaysAhead(m, end).map((day) => ({ day, cents: m.settings.typical_pay_cents }))];
  const past = history(m.balanceCents, first > m.today ? m.today : first, m.today, m.recent.filter((t) => t.kind !== "opening").map((t) => ({ day: t.occurred_on, cents: t.bank_cents })));
  const ahead = forecast(m.balanceCents, m.today, until, changes);
  const spends = past.map(({ day }) => ({ day, cents: m.spends.filter((s) => s.day === day).reduce((n, s) => n + s.cents, 0) }));
  return { past, ahead, spends, lowest: ahead.slice(1).reduce((a, b) => (b.cents < a.cents ? b : a)) };
}
