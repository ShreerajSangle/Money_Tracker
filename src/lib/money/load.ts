import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import type { userClient } from "@/lib/supabase/server";
import { addDays, addMonths, daysBetween, monthStart, paydayAfter, paydaysBetween, todayIn, weekStart, yearStart, type Day, type PaySchedule } from "./dates";
import { moneyIn, type Currency } from "./format";
import { fullWeeks, type Spend } from "./habits";
import { afterSavings, debtPayment, duesBefore, goalStillToFund, heldFor, NEVER, nextDue, safeToSpend, transferOf, type Cadence, type Held, type Part } from "./plan";

const PAGE = 1000;
type Reply = PromiseLike<{ data: unknown[] | null; error: unknown }>;

/** Supabase returns at most 1,000 rows at a time, so a long history has to be read in pages. */
export async function allRows<T>(page: (from: number, to: number) => Reply): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error || !data) throw new Error("Could not load your records");
    rows.push(...(data as T[]));
    if (data.length < PAGE) return rows;
  }
}

export type Movement = {
  id: string; kind: "opening" | "spending" | "refund" | "income" | "adjustment" | "bill" | "goal" | "debt" | "savings" | "lent" | "repaid";
  delta_cents: number; label: string; category_id: string | null; occurred_on: Day;
  bill_id: string | null; goal_id: string | null; debt_id: string | null; due_on: Day | null; payday_on: Day | null;
  savings_id: string | null; to_savings_id: string | null; bank_cents: number; shared_id: string | null; total_cents: number | null; people: number | null; receipt_path: string | null;
  parts: Part[] | null; items: Item[] | null; dismissed: string[];
};
/** A line read from a receipt. */
export type Item = { name: string; cents: number | null };
export const movementColumns = "id, kind, delta_cents, label, category_id, occurred_on, bill_id, goal_id, debt_id, due_on, payday_on, savings_id, to_savings_id, bank_cents, shared_id, total_cents, people, receipt_path, parts, items, dismissed";

export type MonthRow = { month: Day; kind: string; category_id: string | null; total_cents: number };
export type Period = "monthly" | "yearly";
type Settings = { payday_weekday: number; pay_cadence: PaySchedule["cadence"]; pay_anchor: Day; pay_since: Day; typical_pay_cents: number; cushion_cents: number; time_zone: string; currency: Currency; smart_since: string | null };
type CategoryRow = { id: string; name: string; icon: string; color: string; limit_cents: number; period: Period };
type BillRow = { id: string; name: string; icon: string; color: string; amount_cents: number; cadence: Cadence; first_due: Day; savings_id: string | null; total_cents: number | null; people: number | null; pays_all: boolean };
type GoalRow = { id: string; name: string; icon: string; color: string; target_cents: number; already_saved_cents: number; weekly_cents: number; picture_path: string | null };
type DebtRow = { id: string; name: string; icon: string; color: string; borrowed_cents: number; start_cents: number; yearly_rate: number; payment_cents: number; cadence: "weekly" | "monthly"; first_due: Day };

/** What a payment or refund adds to spending, by budget. A deleted budget counts as none. */
export const spendsOf = (t: Pick<Movement, "occurred_on" | "delta_cents" | "label" | "category_id" | "parts">, known: Set<string>): Spend[] =>
  (t.parts ?? [{ category_id: t.category_id, cents: -t.delta_cents }]).map((p) => ({ day: t.occurred_on, cents: p.cents, label: t.label, categoryId: p.category_id && known.has(p.category_id) ? p.category_id : null }));

type Db = Awaited<ReturnType<typeof userClient>>;
/** What the menu and every screen both need, read once per request however many ask. Settings are null until setup is done. */
export const loadBasics = cache(async (db: Db) => {
  const [settings, opening, categories, savings] = await Promise.all([
    db.from("settings").select("payday_weekday, pay_cadence, pay_anchor, pay_since, typical_pay_cents, cushion_cents, time_zone, currency, smart_since").maybeSingle(),
    db.from("transactions").select("occurred_on").eq("kind", "opening").maybeSingle(),
    allRows<CategoryRow>((a, b) => db.from("categories").select("id, name, icon, color, limit_cents, period").order("position").order("created_at").range(a, b)),
    allRows<{ id: string; name: string; start_cents: number; created_at: string }>((a, b) => db.from("savings").select("id, name, start_cents, created_at").order("created_at").range(a, b)),
  ]);
  if (settings.error || opening.error) throw new Error("Could not load your records");
  return { settings: opening.data ? settings.data as Settings | null : null, openedOn: (opening.data?.occurred_on ?? null) as Day | null, categories, savings };
});

/** Everything the screens share, worked out once per request so they can't disagree. */
export const loadMoney = cache(async (from: string) => {
  const { db, member } = await requireMember(from);
  // Nine weeks back covers this week and the eight that make up "usual", and all of last month. One spare for time zones.
  const since = addDays(todayIn("UTC"), -71);
  // From the start of this year, or last month if that was the year before.
  const monthsFrom = [yearStart(addDays(since, 70)), addMonths(monthStart(addDays(since, 70)), -1)].sort()[0];
  const [{ settings, openedOn, categories, savings: savingsRows }, balanceReply, bills, goals, debts, totals, moves, recent, months, savingsTotals, owed] = await Promise.all([
    loadBasics(db),
    db.from("bank_balance").select("balance_cents").maybeSingle(),
    allRows<BillRow>((a, b) => db.from("bills").select("id, name, icon, color, amount_cents, cadence, first_due, savings_id, total_cents, people, pays_all").order("created_at").range(a, b)),
    allRows<GoalRow>((a, b) => db.from("goals").select("id, name, icon, color, target_cents, already_saved_cents, weekly_cents, picture_path").order("created_at").range(a, b)),
    allRows<DebtRow>((a, b) => db.from("debts").select("id, name, icon, color, borrowed_cents, start_cents, yearly_rate, payment_cents, cadence, first_due").order("created_at").range(a, b)),
    allRows<{ linked_id: string; total_cents: number; last_due: Day | null }>((a, b) => db.from("linked_totals").select("linked_id, total_cents, last_due").order("linked_id").range(a, b)),
    allRows<{ from_category: string; to_category: string; amount_cents: number; period_start: Day }>((a, b) => db.from("budget_moves").select("from_category, to_category, amount_cents, period_start").gte("period_start", monthsFrom).order("id").range(a, b)),
    allRows<Movement>((a, b) => db.from("transactions").select(movementColumns).gte("occurred_on", since).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
    allRows<MonthRow>((a, b) => db.from("monthly_totals").select("month, kind, category_id, total_cents").gte("month", monthsFrom).order("month").order("kind").order("category_id").range(a, b)),
    allRows<{ savings_id: string; month: Day; in_cents: number; out_cents: number; earned_cents: number; corrected_cents: number }>((a, b) => db.from("savings_totals").select("savings_id, month, in_cents, out_cents, earned_cents, corrected_cents").order("savings_id").order("month").range(a, b)),
    allRows<{ shared_id: string; label: string; occurred_on: Day; total_cents: number; people: number | null; owed_cents: number }>((a, b) => db.from("owed_to_me").select("shared_id, label, occurred_on, total_cents, people, owed_cents").order("occurred_on").order("shared_id").range(a, b)),
  ]);
  if (balanceReply.error) throw new Error("Could not load your records");
  if (!settings || !openedOn) redirect("/start");

  const weekday = settings.payday_weekday, pay: PaySchedule = { cadence: settings.pay_cadence, anchor: settings.pay_anchor };
  const today = todayIn(settings.time_zone);
  const week = weekStart(today, weekday), nextPayday = paydayAfter(today, pay), month = monthStart(today), year = yearStart(today);
  const balanceCents = Number(balanceReply.data?.balance_cents ?? 0);
  const linked = new Map(totals.map((t) => [t.linked_id, t]));

  const savings = savingsRows.map((s) => {
    const mine = savingsTotals.filter((t) => t.savings_id === s.id), now = mine.find((t) => t.month === month);
    const all = (column: "in_cents" | "out_cents" | "earned_cents" | "corrected_cents") => mine.reduce((n, t) => n + t[column], 0);
    const inCents = all("in_cents"), outCents = all("out_cents"), earnedCents = all("earned_cents"), correctedCents = all("corrected_cents");
    return { id: s.id, name: s.name, addedOn: s.created_at.slice(0, 10) as Day, startCents: s.start_cents, inCents, outCents, earnedCents, correctedCents, balanceCents: s.start_cents + inCents - outCents + earnedCents + correctedCents, monthInCents: now?.in_cents ?? 0, monthOutCents: now?.out_cents ?? 0 };
  });
  // The main account first. Its empty id is what forms send for it.
  const accounts = [{ id: "", name: "Main account", balanceCents }, ...savings.map(({ id, name, balanceCents }) => ({ id, name, balanceCents }))];
  const accountName = (id: string | null) => accounts.find((a) => a.id === (id ?? ""))?.name ?? "Another account";
  const transferText = (t: Movement) => { const { from, to } = transferOf(t); return `${accountName(from)} to ${accountName(to)}`; };
  const saved = new Map(savings.map((s) => [s.id, s.balanceCents]));

  const billList = bills.map((b) => {
    // `cents` is what leaves the bank. Someone who pays a shared bill for everyone needs all of it.
    const repeating = { id: b.id, name: b.name, cents: b.pays_all ? b.total_cents! : b.amount_cents, cadence: b.cadence, firstDue: b.first_due, lastDue: linked.get(b.id)?.last_due ?? null };
    return { ...repeating, icon: b.icon, color: b.color, next: nextDue(repeating), heldCents: heldFor(repeating, today, pay), shareCents: b.amount_cents, totalCents: b.total_cents, people: b.people, paysAll: b.pays_all, savingsId: b.savings_id };
  }).filter((b) => b.next !== NEVER).sort((a, b) => a.next.localeCompare(b.next));

  const debtList = debts.map((d) => {
    const paidHereCents = linked.get(d.id)?.total_cents ?? 0;
    const owedCents = Math.max(0, d.start_cents - paidHereCents);
    const repeating = { id: d.id, name: d.name, cents: debtPayment({ paymentCents: d.payment_cents, owedCents }), cadence: d.cadence, firstDue: d.first_due, lastDue: linked.get(d.id)?.last_due ?? null };
    return {
      ...repeating, icon: d.icon, color: d.color, owedCents, paidHereCents, borrowedCents: Math.max(d.borrowed_cents, owedCents), paymentCents: d.payment_cents, rate: Number(d.yearly_rate), cadence: d.cadence,
      next: nextDue(repeating), heldCents: Math.min(owedCents, owedCents ? heldFor(repeating, today, pay) : 0),
    };
  });

  // Someone paid once a month needs this week's saving and the following weeks' held back too.
  const weeksToCover = Math.ceil(daysBetween(week, nextPayday) / 7);
  const goalList = goals.map((g) => {
    const goal = {
      id: g.id, name: g.name, targetCents: g.target_cents, weeklyCents: g.weekly_cents,
      savedCents: g.already_saved_cents + (linked.get(g.id)?.total_cents ?? 0),
      savedThisWeekCents: recent.filter((t) => t.goal_id === g.id && t.occurred_on >= week).reduce((n, t) => n - t.delta_cents, 0),
    };
    return { ...goal, icon: g.icon, color: g.color, alreadySavedCents: g.already_saved_cents, leftCents: Math.max(0, g.target_cents - goal.savedCents), picturePath: g.picture_path,
      // The name changes with the photo, so a new one is never mistaken for the old.
      picture: g.picture_path && `/goals/${g.id}/picture?v=${g.picture_path.slice(-12, -4)}`, stillToFundCents: goalStillToFund(goal, weeksToCover) };
  });

  // Whole payments, for counting them. For totals, each piece counts in its own budget and a refund takes its amount off.
  const payments: Spend[] = recent.filter((t) => t.kind === "spending").map((t) => ({ day: t.occurred_on, cents: -t.delta_cents, label: t.label, categoryId: t.category_id }));
  const known = new Set(categories.map((c) => c.id));
  const spends = recent.filter((t) => t.kind === "spending" || t.kind === "refund").flatMap((t) => spendsOf(t, known));
  const thisWeek = spends.filter((s) => s.day >= week && s.day <= today);
  const thisMonth = spends.filter((s) => s.day >= month && s.day <= today);
  const periodOf = new Map(categories.map((c) => [c.id, c.period]));
  const budgets = categories.map((c) => {
    const start = c.period === "yearly" ? year : month;
    // Money moves only between two budgets that both run by the month, or both by the year.
    const moved = moves.filter((m) => m.period_start === start && periodOf.get(m.from_category) === c.period && periodOf.get(m.to_category) === c.period)
      .reduce((n, m) => n + (m.to_category === c.id ? m.amount_cents : 0) - (m.from_category === c.id ? m.amount_cents : 0), 0);
    return {
      id: c.id, name: c.name, icon: c.icon, color: c.color, period: c.period, usualCents: c.limit_cents, limitCents: c.limit_cents + moved,
      // Never given a limit, which isn’t the same as having used it all up.
      noLimit: c.limit_cents === 0 && moved === 0,
      spentCents: -months.filter((r) => r.kind === "spending" && r.category_id === c.id && r.month >= start).reduce((n, r) => n + r.total_cents, 0),
    };
  });

  /** Bill and debt payments expected before `until`, less what savings accounts will cover. */
  const expected = (until: Day) => afterSavings([
    ...billList.flatMap((b) => duesBefore(b, until).map((day) => ({ day, cents: b.cents, savingsId: b.savingsId, debt: false }))),
    ...debtList.filter((d) => d.cents > 0).flatMap((d) => duesBefore(d, until).map((day) => ({ day, cents: d.cents, savingsId: null, debt: true }))),
  ], saved).map(({ day, cents, debt }) => ({ day, cents: -cents, debt }));

  const held = (list: { name: string; heldCents: number; next: Day }[]): Held[] => list.map((x) => ({ name: x.name, cents: x.heldCents, due: x.next }));
  const heldBills: Held[] = afterSavings(billList.map((b) => ({ name: b.name, cents: b.heldCents, day: b.next, savingsId: b.savingsId })), saved).map(({ name, cents, day }) => ({ name, cents, due: day }));
  const safe = safeToSpend({
    balanceCents, cushionCents: settings.cushion_cents, today, nextPayday, bills: heldBills, debts: held(debtList),
    goalsCents: goalList.reduce((n, g) => n + g.stillToFundCents, 0),
  });

  // Paydays of the last eight weeks not answered yet, oldest first. Older ones aren't in `recent`, so can't be judged.
  const answered = new Set(recent.map((t) => t.payday_on));
  const askFrom = [addDays(openedOn, 1), settings.pay_since, addDays(today, -55)].sort().at(-1)!;
  const unanswered = pay.cadence === "irregular" ? [] : paydaysBetween(askFrom, addDays(today, 1), pay).filter((day) => !answered.has(day));

  const earned = (from: Day) => months.filter((r) => r.month === from && r.kind === "income").reduce((n, r) => n + r.total_cents, 0);
  // Pay that really arrived: last month if all of it was recorded, otherwise this month so far.
  const lastMonth = addMonths(month, -1), full = openedOn <= lastMonth && earned(lastMonth) > 0;
  const received = { month: full ? lastMonth : month, full, cents: earned(full ? lastMonth : month) };
  const monthly = budgets.filter((b) => b.period === "monthly");

  return {
    db, member, settings, ...moneyIn(settings.currency), accounts, accountName, transferText, weekday, pay, answered, today, week, month, year, nextPayday, openedOn, balanceCents, bills: billList, debts: debtList, goals: goalList, savings, owed, budgets, monthly, months, received, expected, recent, payments, spends, thisWeek, thisMonth, safe, unanswered,
    receivedWeekCents: recent.filter((t) => t.kind === "income" && t.occurred_on >= week).reduce((n, t) => n + t.delta_cents, 0), receivedMonthCents: earned(month),
    spentCents: thisWeek.reduce((n, s) => n + s.cents, 0),
    weeks: fullWeeks(openedOn, today, weekday),
    // Offered the next time something is shared. Nobody's household size is assumed.
    lastPeople: recent.find((t) => t.people)?.people ?? null,
  };
});
export type Money = Awaited<ReturnType<typeof loadMoney>>;
