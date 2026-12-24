"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { colorNames, iconNames, starterBudgets } from "@/components/icon-names";
import { requireMember } from "@/lib/access";
import { todayIn } from "@/lib/money/dates";
import { euro, shortDay } from "@/lib/money/format";
import { loadMoney } from "@/lib/money/load";
import { parseAmount, parseQuickAdd } from "@/lib/money/parse";

/** `done` changes on every success, so a form knows to clear or close itself. */
export type MoneyState = { error?: string; done?: number; note?: string };
type Action = (state: MoneyState, form: FormData) => Promise<MoneyState>;

const id = z.uuid();
const day = z.iso.date();
const name = (max: number) => z.string().trim().min(1).max(max);
const amount = z.string().transform((v, ctx) => parseAmount(v) ?? (ctx.addIssue("not an amount"), z.NEVER));
const optionalAmount = z.string().transform((v, ctx) => (v.trim() === "" ? 0 : parseAmount(v) ?? (ctx.addIssue("not an amount"), z.NEVER)));
const positive = amount.refine((n) => n > 0);
const icon = z.enum(iconNames);
const optionalId = z.union([z.literal("").transform(() => null), id]);

const failed: MoneyState = { error: "That wasn’t saved. Try again in a moment." };
function saved(error: { code?: string } | null, note?: string): MoneyState {
  if (error?.code === "23505") return { error: "That’s already recorded." };
  if (error) return failed;
  revalidatePath("/", "layout"); // every screen draws on the same figures
  return { done: Date.now(), note };
}
/** The first colour nobody is using yet, so neighbours look different. */
const freshColor = (used: { color: string }[]) => colorNames.find((c) => !used.some((u) => u.color === c)) ?? colorNames[used.length % colorNames.length];
const read = <T extends z.ZodType>(shape: T, form: FormData) => shape.safeParse(Object.fromEntries(form));

// Setup and settings --------------------------------------------------------

const settings = { payday: z.coerce.number().int().min(1).max(7), typical: optionalAmount, cushion: optionalAmount };

/** A bank balance may be overdrawn, so a minus sign is allowed here and nowhere else. */
function parseBalance(text: unknown) {
  const t = String(text ?? "").trim().replace("−", "-");
  const cents = parseAmount(t.replace(/^-/, "").replace(/^€-/, "€"));
  return cents === null ? null : t.includes("-") ? -cents : cents;
}

export const setUpMoney: Action = async (_, form) => {
  const { db } = await requireMember("/start");
  const input = read(z.object(settings), form);
  const balance = parseBalance(form.get("balance"));
  if (balance === null) return { error: "Enter your bank balance as a number, like 620 or 620.50." };
  if (!input.success) return { error: "Check your pay and cushion. They should be numbers, like 450." };
  const budgets = [];
  for (const b of starterBudgets) {
    const text = String(form.get(`limit-${b.name}`) ?? "").trim();
    if (!text) continue;
    const limit = parseAmount(text);
    if (limit === null) return { error: `The ${b.name.toLowerCase()} budget should be a number, like 80.` };
    budgets.push({ ...b, limit });
  }
  const { error } = await db.rpc("set_up_money", {
    payday: input.data.payday, typical_pay: input.data.typical, cushion: input.data.cushion, balance, start_on: todayIn("Europe/Dublin"), budgets,
  });
  // Already set up in another tab: carry on to the app.
  if (error && error.code !== "23505") return failed;
  revalidatePath("/", "layout");
  redirect("/");
};

export const saveSettings: Action = async (_, form) => {
  const { db, member } = await requireMember("/account");
  const input = read(z.object(settings), form);
  if (!input.success) return { error: "Pay and cushion should be numbers, like 450." };
  const { error } = await db.from("settings").update({ payday_weekday: input.data.payday, typical_pay_cents: input.data.typical, cushion_cents: input.data.cushion }).eq("user_id", member.user_id);
  return saved(error, "Saved.");
};

/** Matches the app to the bank by recording the difference, so nothing already recorded changes. */
export const correctBalance: Action = async (_, form) => {
  const { db, balanceCents, today } = await loadMoney("/account");
  const actual = parseBalance(form.get("balance"));
  if (actual === null) return { error: "Enter the balance as a number, like 620.50." };
  if (actual === balanceCents) return { done: Date.now(), note: "Already matches your bank." };
  const difference = actual - balanceCents;
  const { error } = await db.from("transactions").insert({ kind: "adjustment", delta_cents: difference, label: "Balance corrected", occurred_on: today });
  return saved(error, `Corrected by ${euro(difference)}.`);
};

export const confirmPay: Action = async (_, form) => {
  const { db, unanswered } = await loadMoney("/");
  const input = read(z.object({ payday: day, amount: z.string(), none: z.string().optional() }), form);
  if (!input.success || !unanswered.includes(input.data.payday)) return { error: "That payday is already recorded." };
  const cents = input.data.none ? 0 : parseAmount(input.data.amount);
  if (cents === null || (!input.data.none && cents === 0)) return { error: "Enter what you received, like 450." };
  const { error } = await db.from("transactions").insert({ kind: "income", delta_cents: cents, label: cents ? "Pay" : "No pay", payday_on: input.data.payday, occurred_on: input.data.payday });
  return saved(error);
};

// Spending ------------------------------------------------------------------

export const addSpending: Action = async (_, form) => {
  const { db, today, openedOn, recent } = await loadMoney("/spending");
  const item = parseQuickAdd(String(form.get("text") ?? ""));
  if (!item) return { error: "Write what it was and how much, like coffee 4.50." };
  const input = read(z.object({ category: optionalId.optional(), day: day.optional() }), form);
  if (!input.success) return { error: "Choose a day and budget from the list." };
  const on = input.data.day ?? today;
  if (on > today || on < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today. Earlier spending is already in your starting balance.` };
  // Nothing chosen: use the budget this was filed under last time.
  const category = input.data.category ?? recent.find((t) => t.kind === "spending" && t.category_id && t.label.toLowerCase() === item.label.toLowerCase())?.category_id ?? null;
  const { error } = await db.from("transactions").insert({ kind: "spending", delta_cents: -item.cents, label: item.label, category_id: category, occurred_on: on });
  return saved(error, `${item.label}, ${euro(item.cents)}, added.`);
};

export const editSpending: Action = async (_, form) => {
  const { db, today, openedOn } = await loadMoney("/spending");
  const input = read(z.object({ id, label: name(120), amount: positive, category: optionalId, day }), form);
  if (!input.success) return { error: "Check the name, amount and day." };
  const { label, amount: cents, category, day: on } = input.data;
  if (on > today || on < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today.` };
  const { error } = await db.from("transactions").update({ label, delta_cents: -cents, category_id: category, occurred_on: on }).eq("id", input.data.id).eq("kind", "spending");
  return saved(error);
};

export async function setCategory(payment: string, category: string): Promise<MoneyState> {
  const { db } = await requireMember("/spending");
  const input = z.object({ payment: id, category: optionalId }).safeParse({ payment, category });
  if (!input.success) return failed;
  const { error } = await db.from("transactions").update({ category_id: input.data.category }).eq("id", input.data.payment).eq("kind", "spending");
  return saved(error);
}

/** Deletes a payment, or undoes a bill, debt, goal or pay entry. The starting balance stays. */
export const removeMovement: Action = async (_, form) => {
  const { db } = await requireMember("/");
  const input = read(z.object({ id }), form);
  if (!input.success) return failed;
  const { error } = await db.from("transactions").delete().eq("id", input.data.id).neq("kind", "opening");
  return saved(error);
};

// Budgets -------------------------------------------------------------------

export const saveBudget: Action = async (_, form) => {
  const { db, budgets } = await loadMoney("/budgets");
  const input = read(z.object({ id: optionalId, name: name(40), amount: optionalAmount, icon }), form);
  if (!input.success) return { error: "Give it a name and a weekly amount, like 80." };
  const row = { name: input.data.name, weekly_limit_cents: input.data.amount, icon: input.data.icon };
  const { error } = input.data.id
    ? await db.from("categories").update(row).eq("id", input.data.id)
    : await db.from("categories").insert({ ...row, color: freshColor(budgets), position: budgets.length + 1 });
  if (error?.code === "23505") return { error: "You already have a budget with that name." };
  return saved(error);
};

export const moveBudget: Action = async (_, form) => {
  const { db, budgets, week } = await loadMoney("/budgets");
  const input = read(z.object({ from: id, to: id, amount: positive }), form);
  if (!input.success || input.data.from === input.data.to) return { error: "Choose two different budgets and an amount." };
  const from = budgets.find((b) => b.id === input.data.from), to = budgets.find((b) => b.id === input.data.to);
  if (!from || !to) return failed;
  const free = Math.max(0, from.limitCents - from.spentCents);
  if (input.data.amount > free) return { error: `${from.name} has ${euro(free)} left to move.` };
  const { error } = await db.from("budget_moves").insert({ week_start: week, from_category: from.id, to_category: to.id, amount_cents: input.data.amount });
  return saved(error, `${euro(input.data.amount)} moved to ${to.name}, for this week.`);
};

// Bills ---------------------------------------------------------------------

export const saveBill: Action = async (_, form) => {
  const { db, bills, today } = await loadMoney("/bills");
  const input = read(z.object({ id: optionalId, name: name(60), amount: positive, cadence: z.enum(["weekly", "monthly", "yearly"]), due: day, icon }), form);
  if (!input.success) return { error: "Check the name, amount and next due date." };
  const { id: billId, due } = input.data;
  const existing = bills.find((b) => b.id === billId);
  // An overdue bill can keep its date. Otherwise the next one is still to come.
  if (due < today && due !== existing?.next) return { error: "Choose the next due date, today or later." };
  if (existing?.lastDue && due <= existing.lastDue) return { error: `You’ve paid this up to ${shortDay(existing.lastDue)}. Undo that payment first.` };
  // Keep the original first date when the due date hasn't moved, so a bill on the 31st stays on the 31st.
  const first_due = existing && due === existing.next && input.data.cadence === existing.cadence ? existing.firstDue : due;
  const row = { name: input.data.name, amount_cents: input.data.amount, cadence: input.data.cadence, first_due, icon: input.data.icon };
  const { error } = billId ? await db.from("bills").update(row).eq("id", billId) : await db.from("bills").insert({ ...row, color: freshColor(bills) });
  return saved(error);
};

export const payBill: Action = async (_, form) => {
  const { db, bills, today } = await loadMoney("/bills");
  const bill = bills.find((b) => b.id === form.get("id"));
  // The date was sent with the page, so an old tab can't pay next month by mistake.
  if (!bill || bill.next !== form.get("due")) return { error: "This changed since you opened the page. Check it and try again." };
  const { error } = await db.from("transactions").insert({ kind: "bill", delta_cents: -bill.cents, label: bill.name, bill_id: bill.id, due_on: bill.next, occurred_on: today });
  return saved(error);
};

// Goals ---------------------------------------------------------------------

export const saveGoal: Action = async (_, form) => {
  const { db, goals } = await loadMoney("/goals");
  const input = read(z.object({ id: optionalId, name: name(60), target: positive, already: optionalAmount, weekly: optionalAmount, icon }), form);
  if (!input.success) return { error: "Check the name and amounts. They should be numbers, like 900." };
  const row = { name: input.data.name, target_cents: input.data.target, already_saved_cents: input.data.already, weekly_cents: input.data.weekly, icon: input.data.icon };
  const { error } = input.data.id ? await db.from("goals").update(row).eq("id", input.data.id) : await db.from("goals").insert({ ...row, color: freshColor(goals) });
  return saved(error);
};

export const moveToGoal: Action = async (_, form) => {
  const { db, goals, today } = await loadMoney("/goals");
  const input = read(z.object({ id, amount: positive, out: z.string().optional() }), form);
  const goal = input.success && goals.find((g) => g.id === input.data.id);
  if (!input.success || !goal) return { error: "Enter an amount, like 20." };
  const { amount: cents, out } = input.data;
  if (out && cents > goal.savedCents) return { error: `There is ${euro(goal.savedCents)} in this goal.` };
  const { error } = await db.from("transactions").insert({ kind: "goal", delta_cents: out ? cents : -cents, label: goal.name, goal_id: goal.id, occurred_on: today });
  return saved(error, out ? `${euro(cents)} back in the bank.` : `${euro(cents)} moved to ${goal.name}.`);
};

// Debts ---------------------------------------------------------------------

export const saveDebt: Action = async (_, form) => {
  const { db, debts, today } = await loadMoney("/debts");
  const input = read(z.object({
    id: optionalId, name: name(60), borrowed: positive, owed: amount, payment: positive, cadence: z.enum(["weekly", "monthly"]), due: day, icon,
    rate: z.string().transform((v) => Number(v.trim().replace(",", ".").replace("%", ""))).pipe(z.number().min(0).max(200)),
  }), form);
  if (!input.success) return { error: "Check the amounts, the interest rate and the next payment date." };
  const { id: debtId, due, owed } = input.data;
  const existing = debts.find((d) => d.id === debtId);
  if (due < today && due !== existing?.next) return { error: "Choose the next payment date, today or later." };
  if (existing?.lastDue && due <= existing.lastDue) return { error: `You’ve paid this up to ${shortDay(existing.lastDue)}. Undo that payment first.` };
  const row = {
    name: input.data.name, borrowed_cents: Math.max(input.data.borrowed, owed), start_cents: owed + (existing?.paidHereCents ?? 0), yearly_rate: input.data.rate,
    payment_cents: input.data.payment, cadence: input.data.cadence, icon: input.data.icon,
    first_due: existing && due === existing.next && input.data.cadence === existing.cadence ? existing.firstDue : due,
  };
  const { error } = debtId ? await db.from("debts").update(row).eq("id", debtId) : await db.from("debts").insert({ ...row, color: freshColor(debts) });
  return saved(error);
};

/** The planned payment settles a due date. Any other amount is an extra payment and doesn't. */
export const payDebt: Action = async (_, form) => {
  const { db, debts, today } = await loadMoney("/debts");
  const debt = debts.find((d) => d.id === form.get("id"));
  if (!debt || debt.owedCents === 0) return { error: "This changed since you opened the page. Check it and try again." };
  const extra = form.get("amount");
  if (extra === null && debt.next !== form.get("due")) return { error: "This changed since you opened the page. Check it and try again." };
  const cents = extra === null ? debt.cents : parseAmount(String(extra));
  if (!cents) return { error: "Enter an amount, like 40." };
  if (cents > debt.owedCents) return { error: `You only owe ${euro(debt.owedCents)} on this.` };
  const { error } = await db.from("transactions").insert({ kind: "debt", delta_cents: -cents, label: debt.name, debt_id: debt.id, due_on: extra === null ? debt.next : null, occurred_on: today });
  return saved(error, `${euro(cents)} paid off ${debt.name}.`);
};

// Shared --------------------------------------------------------------------

const weeklyColumn = { categories: "weekly_limit_cents", goals: "weekly_cents" } as const;

/** Sets the weekly amount of a budget or goal. Sends the new amount, not a step, so a repeat does no harm. */
export async function setWeekly(table: keyof typeof weeklyColumn, row: string, cents: number): Promise<MoneyState> {
  const { db } = await requireMember("/");
  const input = z.object({ table: z.enum(["categories", "goals"]), row: id, cents: z.number().int().min(0).max(100_000_000) }).safeParse({ table, row, cents });
  if (!input.success) return failed;
  const { error } = await db.from(input.data.table).update({ [weeklyColumn[input.data.table]]: input.data.cents }).eq("id", input.data.row);
  return saved(error);
}

export const removeItem: Action = async (_, form) => {
  const { db } = await requireMember("/");
  const input = read(z.object({ table: z.enum(["categories", "bills", "goals", "debts"]), id }), form);
  if (!input.success) return failed;
  const { error } = await db.from(input.data.table).delete().eq("id", input.data.id);
  return saved(error);
};
