import { addDays, daysBetween, weekStart, weekday, type Day } from "./dates";
import { weekdayName, type MoneyText } from "./format";

export type Spend = { day: Day; cents: number; label: string; categoryId: string | null };

/** Comparisons need this many full weeks. Before that, "usual" would mean very little. */
export const WEEKS_NEEDED = 4;
const WEEKS_USED = 8;
export const SMALL_CENTS = 1000;

const total = (list: Spend[]) => list.reduce((n, s) => n + s.cents, 0);

/** Full weeks recorded before this one, oldest first. A week that began before the first record isn't full. */
export function fullWeeks(firstDay: Day, today: Day, payday: number): Day[] {
  const thisWeek = weekStart(today, payday);
  const weeks: Day[] = [];
  for (let w = addDays(thisWeek, -7); w >= firstDay && weeks.length < WEEKS_USED; w = addDays(w, -7)) weeks.unshift(w);
  return weeks;
}

/** This week so far, next to the same days of a usual week. Null while still learning. */
export function nextToUsual(spends: Spend[], weeks: Day[], today: Day, payday: number) {
  if (weeks.length < WEEKS_NEEDED) return null;
  const thisWeek = weekStart(today, payday), offset = daysBetween(thisWeek, today);
  const upTo = (start: Day) => spends.filter((s) => s.day >= start && s.day <= addDays(start, offset));
  const now = upTo(thisWeek);
  const before = weeks.flatMap(upTo);
  const ids = new Set([...now, ...before].map((s) => s.categoryId));
  return {
    nowCents: total(now),
    usualCents: Math.round(total(before) / weeks.length),
    categories: [...ids].map((id) => {
      const mine = now.filter((s) => s.categoryId === id), past = before.filter((s) => s.categoryId === id);
      const usualCents = Math.round(total(past) / weeks.length);
      // The day of this week that ran furthest above its usual amount.
      let topDay: Day | null = null, most = 0;
      for (let i = 0; i <= offset; i++) {
        const day = addDays(thisWeek, i);
        const over = total(mine.filter((s) => s.day === day)) - total(past.filter((s) => weekday(s.day) === weekday(day))) / weeks.length;
        if (over > most) { most = over; topDay = day; }
      }
      const nowCents = total(mine);
      return { id, nowCents, usualCents, gapCents: nowCents - usualCents, topDay };
    }).sort((a, b) => Math.abs(b.gapCents) - Math.abs(a.gapCents)),
  };
}

/** One plain sentence about this week. Null while still learning. */
export function weekSentence(usual: ReturnType<typeof nextToUsual>, nameOf: (id: string | null) => string, money: MoneyText) {
  if (!usual) return null;
  const top = usual.categories[0];
  if (!top || Math.abs(top.gapCents) < 500) return "This week looks like a usual one so far.";
  const amount = money(Math.round(Math.abs(top.gapCents) / 100) * 100), name = nameOf(top.id);
  return top.gapCents > 0
    ? `You spent ${amount} more than usual on ${name}, mostly on ${weekdayName(top.topDay!)}.`
    : `You spent ${amount} less than usual on ${name} so far this week.`;
}

/** Average spent on each day of the week, over full weeks only. Monday first. */
export function byWeekday(spends: Spend[], weeks: Day[]) {
  if (weeks.length < WEEKS_NEEDED) return null;
  const inWeeks = spends.filter((s) => s.day >= weeks[0] && s.day < addDays(weeks.at(-1)!, 7));
  return [1, 2, 3, 4, 5, 6, 7].map((d) => ({ weekday: d, cents: Math.round(total(inWeeks.filter((s) => weekday(s.day) === d)) / weeks.length) }));
}

/** Same name, whatever the capitals. Biggest total first. Give this whole payments, not the pieces of split ones. */
export function places(spends: Spend[]) {
  const groups = new Map<string, { label: string; count: number; cents: number }>();
  for (const s of spends) {
    const key = s.label.trim().toLowerCase();
    const g = groups.get(key) ?? { label: s.label, count: 0, cents: 0 };
    groups.set(key, { ...g, count: g.count + 1, cents: g.cents + s.cents });
  }
  return [...groups.values()].filter((g) => g.count > 1).sort((a, b) => b.cents - a.cents);
}

/** Purchases of 10 or less, in any currency, and what they come to. */
export function smallOnes(spends: Spend[]) {
  const small = spends.filter((s) => s.cents <= SMALL_CENTS);
  return { count: small.length, cents: total(small), top: places(small)[0] ?? null };
}

/** What repeating bills cost per month and per year. */
export function subscriptionCost(bills: { cents: number; cadence: "weekly" | "monthly" | "yearly" | "once" }[]) {
  const yearCents = bills.reduce((n, b) => n + b.cents * { weekly: 52, monthly: 12, yearly: 1, once: 0 }[b.cadence], 0);
  return { yearCents, monthCents: Math.round(yearCents / 12) };
}
