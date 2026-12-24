import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { addDays, todayIn, weekStart, type Day } from "./dates";
import { fullWeeks, type Spend } from "./habits";
import { debtPayment, goalStillToFund, heldFor, nextDue, safeToSpend, type Cadence, type Held } from "./plan";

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
  id: string; kind: "opening" | "spending" | "income" | "adjustment" | "bill" | "goal" | "debt";
  delta_cents: number; label: string; category_id: string | null; occurred_on: Day;
  bill_id: string | null; goal_id: string | null; debt_id: string | null; due_on: Day | null; payday_on: Day | null;
};
export const movementColumns = "id, kind, delta_cents, label, category_id, occurred_on, bill_id, goal_id, debt_id, due_on, payday_on";

type Settings = { payday_weekday: number; typical_pay_cents: number; cushion_cents: number; time_zone: string };
type CategoryRow = { id: string; name: string; icon: string; color: string; weekly_limit_cents: number };
type BillRow = { id: string; name: string; icon: string; color: string; amount_cents: number; cadence: Cadence; first_due: Day };
type GoalRow = { id: string; name: string; icon: string; color: string; target_cents: number; already_saved_cents: number; weekly_cents: number };
type DebtRow = { id: string; name: string; icon: string; color: string; borrowed_cents: number; start_cents: number; yearly_rate: number; payment_cents: number; cadence: "weekly" | "monthly"; first_due: Day };

/** Everything the screens share, worked out once per request so they can't disagree. */
export const loadMoney = cache(async (from: string) => {
  const { db, member } = await requireMember(from);
  // Nine weeks back covers this week and the eight that make up "usual". One spare for time zones.
  const since = addDays(todayIn("UTC"), -71);
  const [settingsReply, openingReply, balanceReply, categories, bills, goals, debts, totals, moves, recent] = await Promise.all([
    db.from("settings").select("payday_weekday, typical_pay_cents, cushion_cents, time_zone").maybeSingle(),
    db.from("transactions").select("occurred_on").eq("kind", "opening").maybeSingle(),
    db.from("bank_balance").select("balance_cents").maybeSingle(),
    allRows<CategoryRow>((a, b) => db.from("categories").select("id, name, icon, color, weekly_limit_cents").order("position").order("created_at").range(a, b)),
    allRows<BillRow>((a, b) => db.from("bills").select("id, name, icon, color, amount_cents, cadence, first_due").order("created_at").range(a, b)),
    allRows<GoalRow>((a, b) => db.from("goals").select("id, name, icon, color, target_cents, already_saved_cents, weekly_cents").order("created_at").range(a, b)),
    allRows<DebtRow>((a, b) => db.from("debts").select("id, name, icon, color, borrowed_cents, start_cents, yearly_rate, payment_cents, cadence, first_due").order("created_at").range(a, b)),
    allRows<{ linked_id: string; total_cents: number; last_due: Day | null }>((a, b) => db.from("linked_totals").select("linked_id, total_cents, last_due").order("linked_id").range(a, b)),
    allRows<{ from_category: string; to_category: string; amount_cents: number; week_start: Day }>((a, b) => db.from("budget_moves").select("from_category, to_category, amount_cents, week_start").gte("week_start", addDays(since, 56)).order("id").range(a, b)),
    allRows<Movement>((a, b) => db.from("transactions").select(movementColumns).gte("occurred_on", since).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
  ]);
  if (settingsReply.error || openingReply.error || balanceReply.error) throw new Error("Could not load your records");
  const settings = settingsReply.data as Settings | null;
  if (!settings || !openingReply.data) redirect("/start");

  const payday = settings.payday_weekday;
  const today = todayIn(settings.time_zone);
  const week = weekStart(today, payday), nextPayday = addDays(week, 7);
  const openedOn = openingReply.data.occurred_on as Day;
  const balanceCents = Number(balanceReply.data?.balance_cents ?? 0);
  const linked = new Map(totals.map((t) => [t.linked_id, t]));

  const billList = bills.map((b) => {
    const repeating = { id: b.id, name: b.name, cents: b.amount_cents, cadence: b.cadence, firstDue: b.first_due, lastDue: linked.get(b.id)?.last_due ?? null };
    return { ...repeating, icon: b.icon, color: b.color, next: nextDue(repeating), heldCents: heldFor(repeating, today, payday) };
  }).sort((a, b) => a.next.localeCompare(b.next));

  const debtList = debts.map((d) => {
    const paidHereCents = linked.get(d.id)?.total_cents ?? 0;
    const owedCents = Math.max(0, d.start_cents - paidHereCents);
    const repeating = { id: d.id, name: d.name, cents: debtPayment({ paymentCents: d.payment_cents, owedCents }), cadence: d.cadence, firstDue: d.first_due, lastDue: linked.get(d.id)?.last_due ?? null };
    return {
      ...repeating, icon: d.icon, color: d.color, owedCents, paidHereCents, borrowedCents: Math.max(d.borrowed_cents, owedCents), paymentCents: d.payment_cents, rate: Number(d.yearly_rate), cadence: d.cadence,
      next: nextDue(repeating), heldCents: Math.min(owedCents, owedCents ? heldFor(repeating, today, payday) : 0),
    };
  });

  const goalList = goals.map((g) => {
    const goal = {
      id: g.id, name: g.name, targetCents: g.target_cents, weeklyCents: g.weekly_cents,
      savedCents: g.already_saved_cents + (linked.get(g.id)?.total_cents ?? 0),
      savedThisWeekCents: recent.filter((t) => t.goal_id === g.id && t.occurred_on >= week).reduce((n, t) => n - t.delta_cents, 0),
    };
    return { ...goal, icon: g.icon, color: g.color, alreadySavedCents: g.already_saved_cents, stillToFundCents: goalStillToFund(goal) };
  });

  const spends: Spend[] = recent.filter((t) => t.kind === "spending").map((t) => ({ day: t.occurred_on, cents: -t.delta_cents, label: t.label, categoryId: t.category_id }));
  const thisWeek = spends.filter((s) => s.day >= week && s.day <= today);
  const spentIn = (id: string | null) => thisWeek.filter((s) => s.categoryId === id).reduce((n, s) => n + s.cents, 0);
  const weekMoves = moves.filter((m) => m.week_start === week);
  const budgets = categories.map((c) => ({
    id: c.id, name: c.name, icon: c.icon, color: c.color, weeklyCents: c.weekly_limit_cents, spentCents: spentIn(c.id),
    // What was moved in or out this week, on top of the usual limit.
    limitCents: c.weekly_limit_cents + weekMoves.reduce((n, m) => n + (m.to_category === c.id ? m.amount_cents : 0) - (m.from_category === c.id ? m.amount_cents : 0), 0),
  }));

  const held = (list: { name: string; heldCents: number; next: Day }[]): Held[] => list.map((x) => ({ name: x.name, cents: x.heldCents, due: x.next }));
  const safe = safeToSpend({
    balanceCents, cushionCents: settings.cushion_cents, today, payday, bills: held(billList), debts: held(debtList),
    goalsCents: goalList.reduce((n, g) => n + g.stillToFundCents, 0),
  });

  // Of the last eight paydays, those not answered yet, oldest first. Older ones aren't in `recent`, so can't be judged.
  const answered = new Set(recent.map((t) => t.payday_on));
  const unanswered: Day[] = [];
  for (let day = week; day > openedOn && day > addDays(week, -56); day = addDays(day, -7)) if (!answered.has(day)) unanswered.unshift(day);

  return {
    db, member, settings, payday, today, week, nextPayday, openedOn, balanceCents, bills: billList, debts: debtList, goals: goalList, budgets, recent, spends, thisWeek, safe, unanswered,
    spentCents: thisWeek.reduce((n, s) => n + s.cents, 0),
    limitCents: budgets.reduce((n, b) => n + b.limitCents, 0),
    weeks: fullWeeks(openedOn, today, payday),
  };
});
export type Money = Awaited<ReturnType<typeof loadMoney>>;
