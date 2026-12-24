import { addDays, addMonths, type Day } from "./dates";
import type { Movement } from "./load";

/** One piece of what was spent. `group` is a budget's id, "bills", or null for no budget. A refund counts as less than zero. */
export type Line = { id: string; day: Day; label: string; cents: number; group: string | null };

/** The payments behind the spending totals, counted the same way as monthly_totals counts them. */
export const linesOf = (rows: Movement[], budgets: Set<string>): Line[] => rows.flatMap((t): Line[] => {
  const line = (cents: number, group: string | null) => ({ id: t.id, day: t.occurred_on, label: t.label, cents, group });
  const known = (id: string | null) => (id && budgets.has(id) ? id : null);
  if (t.kind === "bill") return [line(-t.delta_cents, "bills")];
  if (t.kind !== "spending" && t.kind !== "refund") return [];
  return t.parts ? t.parts.map((p) => line(p.cents, known(p.category_id))) : [line(-t.delta_cents, known(t.category_id))];
});

export type Span = { from: Day; to: Day };
/** A finished month is compared with the whole month before, an unfinished one with the same days of it. */
export function spansFor(month: Day, today: Day): { now: Span; before: Span; partial: boolean } {
  const last = addDays(addMonths(month, 1), -1), partial = today < last, to = partial ? today : last, from = addMonths(month, -1), end = addDays(month, -1);
  const same = `${from.slice(0, 8)}${to.slice(8)}`;
  return { now: { from: month, to }, before: { from, to: partial && same < end ? same : end }, partial };
}

export type Change = { group: string | null; nowCents: number; beforeCents: number; gapCents: number; now: Line[]; before: Line[] };
/** What differs most between the two spans, each with the payments that add up to it. */
export function whatChanged(lines: Line[], now: Span, before: Span): Change[] {
  const within = (s: Span) => lines.filter((l) => l.day >= s.from && l.day <= s.to), [a, b] = [within(now), within(before)], sum = (list: Line[]) => list.reduce((n, l) => n + l.cents, 0);
  return [...new Set([...a, ...b].map((l) => l.group))].map((group) => {
    const mine = a.filter((l) => l.group === group), past = b.filter((l) => l.group === group), nowCents = sum(mine), beforeCents = sum(past);
    return { group, nowCents, beforeCents, gapCents: nowCents - beforeCents, now: mine, before: past };
  }).filter((c) => Math.abs(c.gapCents) >= 100).sort((x, y) => Math.abs(y.gapCents) - Math.abs(x.gapCents));
}
