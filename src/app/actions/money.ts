"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { starterBudgets } from "@/components/icon-names";
import { requireMember } from "@/lib/access";
import { addDays, MONDAY, payCadences, todayIn, weekday, type Day } from "@/lib/money/dates";
import { currencyCodes, shortDay } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";
import { MAX_CENTS, parseAmount, parseBalance, parseQuickAdd } from "@/lib/money/parse";
import { amount, day, failed, freshColor, icon, id, name, optionalAmount, optionalId, paydayFor, positive, read, readParts, readShare, saved, type Action, type MoneyState } from "@/lib/money/record";
import { deleteReceipt, storeReceipt } from "@/lib/receipts";
import { isNew } from "@/lib/smart/entry";
import { readWaiting } from "@/lib/smart/read";
import { adviser, draftFrom } from "@/lib/smart/suggest";

// Setup and settings --------------------------------------------------------

const settings = z.object({
  cadence: z.enum(payCadences), payday: z.coerce.number().int().min(1).max(7).default(1), next: day.optional(), typical: optionalAmount.default(0), cushion: optionalAmount,
}).refine((s) => s.next || s.cadence === "weekly" || s.cadence === "irregular");

/** Any one payday is enough to work out the rest, and which day a spending week starts on. */
function schedule({ cadence, payday, next }: z.infer<typeof settings>): { anchor: Day; payday: number } {
  if (cadence === "weekly") return { anchor: addDays(MONDAY, payday - 1), payday };
  if (cadence === "irregular") return { anchor: MONDAY, payday: 1 };
  return { anchor: next!, payday: cadence === "monthly" ? 1 : weekday(next!) };
}
/** The zone comes from the person's device, so check it is one we can use. */
function knownZone(zone: unknown) {
  try { todayIn(String(zone)); return String(zone); } catch { return "Europe/Dublin"; }
}

export const setUpMoney: Action = async (_, form) => {
  const { db } = await requireMember("/start");
  const input = read(settings, form);
  const balance = parseBalance(String(form.get("balance") ?? "")), currency = z.enum(currencyCodes).safeParse(form.get("currency"));
  if (!currency.success) return { error: "Choose your currency." };
  if (balance === null) return { error: "Enter your main account’s balance as a number, like 620 or 620.50." };
  if (!input.success) return { error: "Check your payday, pay and cushion. Amounts should be numbers, like 450." };
  // Other accounts, each with what it holds today. A row left completely blank is skipped.
  const accounts = [], holds = form.getAll("account-balance");
  for (const [i, title] of form.getAll("account-name").entries()) {
    const text = String(holds[i] ?? "").trim(), called = name(60).safeParse(title), held = text ? parseBalance(text) : 0;
    if (!called.success && !text) continue;
    if (!called.success || held === null || i >= 20) return { error: "Give each account a name, and what’s in it as a number, like 400." };
    accounts.push({ name: called.data, balance: held });
  }
  const budgets = [];
  for (const b of starterBudgets) {
    const text = String(form.get(`limit-${b.name}`) ?? "").trim();
    if (!text) continue;
    const limit = parseAmount(text);
    if (limit === null) return { error: `The ${b.name.toLowerCase()} budget should be a number, like 80.` };
    budgets.push({ ...b, limit });
  }
  const zone = knownZone(form.get("zone"));
  const { error } = await db.rpc("set_up_money", {
    ...schedule(input.data), cadence: input.data.cadence, typical_pay: input.data.typical, cushion: input.data.cushion, balance, start_on: todayIn(zone), zone, sign: currency.data, accounts, budgets,
  });
  // Already set up in another tab: carry on to the app.
  if (error && error.code !== "23505") return failed;
  revalidatePath("/", "layout");
  redirect("/");
};

export const saveSettings: Action = async (_, form) => {
  const { db, member, settings: now, nextPayday, today } = await loadMoney("/account");
  const input = read(settings, form);
  if (!input.success) return { error: "Check your payday. Pay and cushion should be numbers, like 450." };
  const { cadence, typical, cushion, next } = input.data;
  const plan = schedule(input.data);
  // Same next payday: keep the known one, so pay on the 31st goes back to the 31st after a short month.
  const same = cadence === now.pay_cadence && (cadence === "weekly" ? plan.payday === now.payday_weekday : cadence === "irregular" || next === nextPayday);
  const { error } = await db.from("settings").update({
    typical_pay_cents: typical, cushion_cents: cushion, ...(!same && { pay_cadence: cadence, payday_weekday: plan.payday, pay_anchor: plan.anchor, pay_since: today }),
  }).eq("user_id", member.user_id);
  return saved(error, "Saved.");
};

/** Changes the sign beside every amount. The numbers stay as they are. */
export const saveCurrency: Action = async (_, form) => {
  const { db, member } = await requireMember("/account");
  const input = z.enum(currencyCodes).safeParse(form.get("currency"));
  if (!input.success) return { error: "Choose a currency from the list." };
  const { error } = await db.from("settings").update({ currency: input.data }).eq("user_id", member.user_id);
  return saved(error);
};

/** Matches the app to the bank by recording the difference, so nothing already recorded changes. */
export const correctBalance: Action = async (_, form) => {
  const { db, balanceCents, today, money } = await loadMoney("/account");
  const actual = parseBalance(String(form.get("balance") ?? ""));
  if (actual === null) return { error: "Enter the balance as a number, like 620.50." };
  if (actual === balanceCents) return { done: Date.now(), note: "Already matches." };
  const difference = actual - balanceCents;
  const { error } = await db.from("transactions").insert({ kind: "adjustment", delta_cents: difference, label: "Balance corrected", occurred_on: today });
  return saved(error, `Corrected by ${money(difference)}.`);
};

// Pay -----------------------------------------------------------------------

/** Which account a form chose. Null is the main account, undefined is one that isn't theirs. */
const chosen = (m: Money, id: FormDataEntryValue | null) => (id ? m.savings.find((s) => s.id === id)?.id : null);

/** Records money that arrived and, in the same step, any part of it moved to savings. */
async function recordPay(m: Money, form: FormData, cents: number, on: Day, payday: Day | null, label: string) {
  if (on > m.today || on < m.openedOn) return { error: `Choose a day from ${shortDay(m.openedOn)} to today. Earlier pay is already in your opening balance.` };
  const into = chosen(m, form.get("into")), move = optionalAmount.safeParse(String(form.get("save") ?? ""));
  if (into === undefined) return { error: "Choose the account it went into." };
  if (!move.success || move.data > cents) return { error: "The part for savings should be a number, and no more than you received." };
  const account = m.savings.find((s) => s.id === form.get("account")) ?? m.savings[0], part = into ? 0 : move.data;
  const rows: Record<string, unknown>[] = [{ kind: "income", delta_cents: cents, label, payday_on: payday, to_savings_id: into, occurred_on: on }];
  if (part && account) rows.push({ kind: "savings", delta_cents: -part, label: `Main account to ${account.name}`, savings_id: account.id, occurred_on: on });
  const { error } = await m.db.from("transactions").insert(rows);
  return saved(error, `${m.money(cents)} added${into ? ` to ${m.accountName(into)}` : ""}${part && account ? `, ${m.money(part)} of it moved to ${account.name}` : ""}.`);
}

/** Answers "did your pay arrive?". It counts in the month it arrived, which may not be the month of the payday. */
export const confirmPay: Action = async (_, form) => {
  const m = await loadMoney("/");
  const input = read(z.object({ payday: day, amount: z.string(), day: day.optional(), none: z.string().optional() }), form);
  if (!input.success || !m.unanswered.includes(input.data.payday)) return { error: "That payday is already recorded." };
  const cents = input.data.none ? 0 : parseAmount(input.data.amount);
  if (cents === null || (!input.data.none && cents === 0)) return { error: "Enter what you received, like 450." };
  return recordPay(m, form, cents, input.data.day ?? input.data.payday, input.data.payday, cents ? "Salary" : "No pay");
};

export const addPay: Action = async (_, form) => {
  const m = await loadMoney("/reports");
  const input = read(z.object({ amount: positive, day, what: z.enum(["pay", "other", "refund"]) }), form);
  if (!input.success) return { error: "Enter what you received, like 450, and the day it arrived." };
  const { amount: cents, day: on, what } = input.data;
  if (what === "refund") {
    const from = name(120).safeParse(form.get("label")), category = optionalId.safeParse(form.get("category") ?? "");
    if (!from.success || !category.success) return { error: "Say who refunded you, and which budget it came from." };
    if (on > m.today || on < m.openedOn) return { error: `Choose a day from ${shortDay(m.openedOn)} to today.` };
    const { error } = await m.db.from("transactions").insert({ kind: "refund", delta_cents: cents, label: from.data, category_id: category.data, occurred_on: on });
    return saved(error, `${m.money(cents)} back from ${from.data}. It comes off your spending, and isn’t counted as income.`);
  }
  if (what === "other") return recordPay(m, form, cents, on, null, "Other money in");
  return recordPay(m, form, cents, on, paydayFor(m, on, m.answered), "Salary");
};

export const editPay: Action = async (_, form) => {
  const m = await loadMoney("/reports"), { db, today, openedOn } = m;
  const input = read(z.object({ id, amount: positive, day }), form), into = chosen(m, form.get("into"));
  if (!input.success || into === undefined) return { error: "Check the amount, day and account." };
  if (input.data.day > today || input.data.day < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today.` };
  const { error } = await db.from("transactions").update({ delta_cents: input.data.amount, occurred_on: input.data.day, to_savings_id: into }).eq("id", input.data.id).eq("kind", "income");
  return saved(error);
};

// Spending ------------------------------------------------------------------

/** Saves a payment, what it lent to others, and its receipt. */
async function savePayment(m: Money, form: FormData, payment: string | null, title: string, cents: number, budget: string | null, on: Day): Promise<{ error?: { code?: string } | null; problem?: string; share: number }> {
  const split = readShare(form, cents);
  if (split.error !== undefined) return { problem: split.error, share: 0 };
  const pieces = readParts(form, cents, split.share, (category) => m.budgets.some((b) => b.id === category));
  if (pieces.error) return { problem: pieces.error, share: 0 };
  const old = payment ? (await m.db.from("transactions").select("receipt_path").eq("id", payment).maybeSingle()).data?.receipt_path : null;
  const receipt = await storeReceipt(m.db, m.member.user_id, form.get("receipt"));
  if (receipt.error) return { problem: receipt.error, share: 0 };
  const { error } = await m.db.rpc("save_spending", { payment, title, share: split.share, budget: pieces.parts ? null : budget, on_day: on, whole: split.whole, split: split.split, paid_all: split.paidAll, receipt: receipt.path, pieces: pieces.parts });
  if (error) await deleteReceipt(m.db, receipt.path);
  else if (receipt.path) await deleteReceipt(m.db, old); // the new file takes the old one's place
  return { error, share: split.share };
}

/** Nothing is filed for them. The suggestion waits beside the payment until they say yes or no. */
async function suggestBudget(m: Money, label: string, on: Day) {
  const { data } = await m.db.from("transactions").select("id, delta_cents").eq("kind", "spending").eq("label", label).eq("occurred_on", on).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!data) return;
  const seen = { label, day: on, out: true, cents: -data.delta_cents, currency: m.settings.currency, items: [], doubts: [] };
  const draft = { ...draftFrom(m, await adviser(m), seen, { source: "typed" }), payment_id: data.id };
  if (!draft.asking && (!draft.entry.category || isNew(draft.entry.category))) return;
  const { error } = await m.db.from("drafts").insert(draft);
  if (!error && draft.asking) after(() => readWaiting(m));
}

export const addSpending: Action = async (_, form) => {
  const m = await loadMoney("/spending");
  const { today, openedOn, recent, money } = m;
  const item = parseQuickAdd(String(form.get("text") ?? ""));
  if (!item) return { error: "Write what it was and how much, like coffee 4.50." };
  const input = read(z.object({ category: optionalId.optional(), day: day.optional() }), form);
  if (!input.success) return { error: "Choose a day and budget from the list." };
  const on = input.data.day ?? today;
  if (on > today || on < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today. Earlier spending is already in your opening balance.` };
  // Nothing chosen: use the budget this was filed under last time.
  const category = input.data.category ?? recent.find((t) => t.kind === "spending" && t.category_id && t.label.toLowerCase() === item.label.toLowerCase())?.category_id ?? null;
  const result = await savePayment(m, form, null, item.label, item.cents, category, on);
  if (result.problem) return { error: result.problem };
  if (!result.error && !category && !form.get("split")) await suggestBudget(m, item.label, on);
  return saved(result.error ?? null, result.share === item.cents ? `${item.label}, ${money(item.cents)}, added.` : `${item.label} added. Your share is ${money(result.share)} of ${money(item.cents)}.`);
};

export const editSpending: Action = async (_, form) => {
  const m = await loadMoney("/spending");
  const { today, openedOn } = m;
  const input = read(z.object({ id, label: name(120), amount: positive, category: optionalId, day }), form);
  if (!input.success) return { error: "Check the name, amount and day." };
  const { label, amount: cents, category, day: on } = input.data;
  if (on > today || on < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today.` };
  const result = await savePayment(m, form, input.data.id, label, cents, category, on);
  if (result.problem) return { error: result.problem };
  if (result.error?.code === "P0001") return { error: "You’ve been paid back more than this would leave owing. Undo a repayment first." };
  return saved(result.error ?? null);
};

export const editRefund: Action = async (_, form) => {
  const { db, today, openedOn } = await loadMoney("/spending");
  const input = read(z.object({ id, label: name(120), amount: positive, category: optionalId, day }), form);
  if (!input.success) return { error: "Check the name, amount and day." };
  if (input.data.day > today || input.data.day < openedOn) return { error: `Choose a day from ${shortDay(openedOn)} to today.` };
  const { error } = await db.from("transactions").update({ label: input.data.label, delta_cents: input.data.amount, category_id: input.data.category, occurred_on: input.data.day }).eq("id", input.data.id).eq("kind", "refund");
  return saved(error);
};

export const removeReceipt: Action = async (_, form) => {
  const { db } = await requireMember("/spending");
  const input = read(z.object({ id }), form);
  if (!input.success) return failed;
  const { data } = await db.from("transactions").select("receipt_path").eq("id", input.data.id).maybeSingle();
  const { error } = await db.from("transactions").update({ receipt_path: null }).eq("id", input.data.id);
  if (!error) await deleteReceipt(db, data?.receipt_path);
  return saved(error);
};

/** Money coming back from the people a shared cost was paid for. It isn't income. */
export const recordRepayment: Action = async (_, form) => {
  const { db, owed, today, money } = await loadMoney("/spending");
  const input = read(z.object({ id, amount: positive }), form);
  const cost = input.success && owed.find((o) => o.shared_id === input.data.id);
  if (!input.success || !cost) return { error: "Enter an amount, like 25." };
  if (input.data.amount > cost.owed_cents) return { error: `Only ${money(cost.owed_cents)} is still owed on this.` };
  const { error } = await db.from("transactions").insert({ kind: "repaid", delta_cents: input.data.amount, label: cost.label, shared_id: cost.shared_id, occurred_on: today });
  return saved(error, `${money(input.data.amount)} back in your main account.`);
};

export async function setCategory(payment: string, category: string): Promise<MoneyState> {
  const { db } = await requireMember("/spending");
  const input = z.object({ payment: id, category: optionalId }).safeParse({ payment, category });
  if (!input.success) return failed;
  // One budget for all of it, so any split between budgets ends.
  const { error } = await db.from("transactions").update({ category_id: input.data.category, parts: null }).eq("id", input.data.payment).in("kind", ["spending", "refund"]);
  return saved(error);
}

/** Deletes a payment, or undoes a bill, debt, goal, savings, repayment or pay entry. The opening balance stays. */
export const removeMovement: Action = async (_, form) => {
  const { db } = await requireMember("/");
  const input = read(z.object({ id }), form);
  if (!input.success) return failed;
  const { data } = await db.from("transactions").select("receipt_path").eq("id", input.data.id).maybeSingle();
  // What was lent goes with the shared payment it belongs to, never on its own.
  const { error } = await db.from("transactions").delete().eq("id", input.data.id).neq("kind", "opening").neq("kind", "lent");
  if (!error) await deleteReceipt(db, data?.receipt_path);
  return saved(error);
};

// Budgets -------------------------------------------------------------------

export const saveBudget: Action = async (_, form) => {
  const { db, budgets } = await loadMoney("/budgets");
  const input = read(z.object({ id: optionalId, name: name(40), amount: optionalAmount, period: z.enum(["monthly", "yearly"]), icon }), form);
  if (!input.success) return { error: "Give it a name and an amount, like 300." };
  const row = { name: input.data.name, limit_cents: input.data.amount, period: input.data.period, icon: input.data.icon };
  const { error } = input.data.id
    ? await db.from("categories").update(row).eq("id", input.data.id)
    : await db.from("categories").insert({ ...row, color: freshColor(budgets), position: budgets.length + 1 });
  if (error?.code === "23505") return { error: "You already have a budget with that name." };
  return saved(error);
};

export const moveBudget: Action = async (_, form) => {
  const { db, budgets, month, year, money } = await loadMoney("/budgets");
  const input = read(z.object({ from: id, to: id, amount: positive }), form);
  if (!input.success || input.data.from === input.data.to) return { error: "Choose two different budgets and an amount." };
  const from = budgets.find((b) => b.id === input.data.from), to = budgets.find((b) => b.id === input.data.to);
  if (!from || !to || from.period !== to.period) return failed;
  const yearly = from.period === "yearly";
  const free = Math.max(0, from.limitCents - from.spentCents);
  if (input.data.amount > free) return { error: `${from.name} has ${money(free)} left to move.` };
  const { error } = await db.from("budget_moves").insert({ period_start: yearly ? year : month, from_category: from.id, to_category: to.id, amount_cents: input.data.amount });
  return saved(error, `${money(input.data.amount)} moved to ${to.name}, for this ${yearly ? "year" : "month"}.`);
};

const changedSince = { error: "This changed since you opened the page. Check it and try again." };

// Bills ---------------------------------------------------------------------

export const saveBill: Action = async (_, form) => {
  const { db, bills, savings, today } = await loadMoney("/bills");
  const input = read(z.object({ id: optionalId, name: name(60), amount: positive, cadence: z.enum(["weekly", "monthly", "yearly", "once"]), due: day, icon }), form);
  if (!input.success) return { error: "Check the name, amount and next due date." };
  const { id: billId, due } = input.data;
  const existing = bills.find((b) => b.id === billId);
  // An overdue bill can keep its date. Otherwise the next one is still to come.
  if (due < today && due !== existing?.next) return { error: "Choose the next due date, today or later." };
  if (existing?.lastDue && due <= existing.lastDue) return { error: `You’ve paid this up to ${shortDay(existing.lastDue)}. Undo that payment first.` };
  // Keep the original first date when the due date hasn't moved, so a bill on the 31st stays on the 31st.
  const first_due = existing && due === existing.next && input.data.cadence === existing.cadence ? existing.firstDue : due;
  const split = readShare(form, input.data.amount);
  if (split.error !== undefined) return { error: split.error };
  const row = {
    name: input.data.name, amount_cents: split.share, total_cents: split.whole, people: split.split, pays_all: split.paidAll, cadence: input.data.cadence, first_due, icon: input.data.icon,
    savings_id: savings.find((s) => s.id === form.get("savings"))?.id ?? null,
  };
  const { error } = billId ? await db.from("bills").update(row).eq("id", billId) : await db.from("bills").insert({ ...row, color: freshColor(bills) });
  return saved(error);
};

export const payBill: Action = async (_, form) => {
  const { db, bills, today } = await loadMoney("/bills");
  const bill = bills.find((b) => b.id === form.get("id"));
  // The date was sent with the page, so an old tab can't pay next month by mistake.
  if (!bill || bill.next !== form.get("due")) return changedSince;
  // Paying for everyone: this person's share is the bill, and the rest is owed to them. Both rows are saved, or neither.
  const payment = randomUUID(), lent = bill.cents - bill.shareCents;
  const rows: Record<string, unknown>[] = [{ id: payment, kind: "bill", delta_cents: -bill.shareCents, label: bill.name, bill_id: bill.id, due_on: bill.next, total_cents: bill.totalCents, people: bill.people, occurred_on: today }];
  if (lent) rows.push({ id: randomUUID(), kind: "lent", delta_cents: -lent, label: bill.name, shared_id: payment, occurred_on: today });
  const { error } = await db.from("transactions").insert(rows);
  return saved(error);
};

// Savings accounts ----------------------------------------------------------

/** A new account opens with what it holds today. After that, a difference is recorded as a correction. */
export const saveSavings: Action = async (_, form) => {
  const { db, savings, today } = await loadMoney("/bills");
  const input = read(z.object({ id: optionalId, name: name(60) }), form), holds = parseBalance(String(form.get("balance") ?? ""));
  if (!input.success || holds === null) return { error: "Give it a name, and what’s in it now as a number, like 400." };
  if (!input.data.id) return saved((await db.from("savings").insert({ name: input.data.name, start_cents: holds })).error);
  const now = savings.find((s) => s.id === input.data.id);
  if (!now) return failed;
  const { error } = await db.from("savings").update({ name: input.data.name }).eq("id", now.id);
  if (error || holds === now.balanceCents) return saved(error);
  return saved((await db.from("transactions").insert({ kind: "adjustment", delta_cents: holds - now.balanceCents, label: "Balance corrected", to_savings_id: now.id, occurred_on: today })).error);
};

/** Moves money between a person's own accounts, as one record. It is never income or spending. */
export const transfer: Action = async (_, form) => {
  const m = await loadMoney("/");
  const input = read(z.object({ amount: positive, day }), form), from = chosen(m, form.get("from")), to = chosen(m, form.get("to"));
  if (!input.success) return { error: "Enter an amount, like 100, and the day you moved it." };
  if (from === undefined || to === undefined || from === to) return { error: "Choose two different accounts." };
  const { amount: cents, day: on } = input.data, left = m.savings.find((s) => s.id === from)?.balanceCents;
  if (on > m.today || on < m.openedOn) return { error: `Choose a day from ${shortDay(m.openedOn)} to today.` };
  if (left !== undefined && cents > left) return { error: `There is ${m.money(left)} in ${m.accountName(from)}.` };
  const label = `${m.accountName(from)} to ${m.accountName(to)}`;
  const { error } = await m.db.from("transactions").insert({ kind: "savings", delta_cents: from ? cents : -cents, label, savings_id: from ?? to, to_savings_id: from ? to : null, occurred_on: on });
  return saved(error, `${m.money(cents)} moved to ${m.accountName(to)}.`);
};

// Goals ---------------------------------------------------------------------

export const saveGoal: Action = async (_, form) => {
  const { db, member, goals } = await loadMoney("/goals");
  const input = read(z.object({ id: optionalId, name: name(60), target: positive, already: optionalAmount, weekly: optionalAmount, icon }), form);
  if (!input.success) return { error: "Check the name and amounts. They should be numbers, like 900." };
  const old = goals.find((g) => g.id === input.data.id)?.picturePath, picture = await storeReceipt(db, member.user_id, form.get("picture"), true);
  if (picture.error) return { error: picture.error };
  const row = {
    name: input.data.name, target_cents: input.data.target, already_saved_cents: input.data.already, weekly_cents: input.data.weekly, icon: input.data.icon,
    ...(picture.path ? { picture_path: picture.path } : form.get("remove-picture") ? { picture_path: null } : {}),
  };
  const { error } = input.data.id ? await db.from("goals").update(row).eq("id", input.data.id) : await db.from("goals").insert({ ...row, color: freshColor(goals) });
  // Whichever photo nothing points to any more is deleted.
  if (error) await deleteReceipt(db, picture.path);
  else if ("picture_path" in row) await deleteReceipt(db, old);
  return saved(error);
};

/** Saves what every goal still needs this week, or up to payday. All of them, or none. */
export const saveAllGoals: Action = async (_, form) => {
  const { db, goals, today, money } = await loadMoney("/goals");
  const rows = goals.filter((g) => g.stillToFundCents > 0).map((g) => ({ kind: "goal", delta_cents: -g.stillToFundCents, label: g.name, goal_id: g.id, occurred_on: today }));
  const cents = -rows.reduce((n, r) => n + r.delta_cents, 0);
  // The amount agreed to was sent along, so nothing else can be moved if a goal changed since.
  if (!rows.length || form.get("cents") !== String(cents)) return changedSince;
  const { error } = await db.from("transactions").insert(rows);
  return saved(error, `${money(cents)} moved to ${rows.length === 1 ? rows[0].label : `${rows.length} goals`}.`);
};

export const moveToGoal: Action = async (_, form) => {
  const { db, goals, today, money } = await loadMoney("/goals");
  const input = read(z.object({ id, amount: positive, out: z.string().optional() }), form);
  const goal = input.success && goals.find((g) => g.id === input.data.id);
  if (!input.success || !goal) return { error: "Enter an amount, like 20." };
  const { amount: cents, out } = input.data;
  if (out && cents > goal.savedCents) return { error: `There is ${money(goal.savedCents)} in this goal.` };
  const { error } = await db.from("transactions").insert({ kind: "goal", delta_cents: out ? cents : -cents, label: goal.name, goal_id: goal.id, occurred_on: today });
  return saved(error, out ? `${money(cents)} back in your main account.` : `${money(cents)} moved to ${goal.name}.`);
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
  const { db, debts, today, money } = await loadMoney("/debts");
  const debt = debts.find((d) => d.id === form.get("id"));
  if (!debt || debt.owedCents === 0) return changedSince;
  const extra = form.get("amount");
  if (extra === null && debt.next !== form.get("due")) return changedSince;
  const cents = extra === null ? debt.cents : parseAmount(String(extra));
  if (!cents) return { error: "Enter an amount, like 40." };
  if (cents > debt.owedCents) return { error: `You only owe ${money(debt.owedCents)} on this.` };
  const { error } = await db.from("transactions").insert({ kind: "debt", delta_cents: -cents, label: debt.name, debt_id: debt.id, due_on: extra === null ? debt.next : null, occurred_on: today });
  return saved(error, `${money(cents)} paid off ${debt.name}.`);
};

/** Records the next planned payment on every debt. All of them, or none. */
export const payAllDebts: Action = async (_, form) => {
  const { db, debts, today, money } = await loadMoney("/debts");
  const rows = debts.filter((d) => d.cents > 0).map((d) => ({ kind: "debt", delta_cents: -d.cents, label: d.name, debt_id: d.id, due_on: d.next, occurred_on: today }));
  const agreed = debts.filter((d) => d.cents > 0).map((d) => `${d.id} ${d.next} ${d.cents}`).join();
  if (!rows.length || form.get("agreed") !== agreed) return changedSince;
  const { error } = await db.from("transactions").insert(rows);
  return saved(error, `${money(-rows.reduce((n, r) => n + r.delta_cents, 0))} paid off ${rows.length === 1 ? rows[0].label : `${rows.length} debts`}.`);
};

// Shared --------------------------------------------------------------------

const amountColumn = { categories: "limit_cents", goals: "weekly_cents", debts: "payment_cents" } as const;

/** Sets a budget's limit, what goes into a goal each week, or each payment on a debt. Sends the new amount, not a step, so a repeat does no harm. */
export async function setAmount(table: keyof typeof amountColumn, row: string, cents: number): Promise<MoneyState> {
  const { db } = await requireMember("/");
  const input = z.object({ table: z.enum(["categories", "goals", "debts"]), row: id, cents: z.number().int().min(table === "debts" ? 1 : 0).max(MAX_CENTS) }).safeParse({ table, row, cents });
  if (!input.success) return failed;
  const { error } = await db.from(input.data.table).update({ [amountColumn[input.data.table]]: input.data.cents }).eq("id", input.data.row);
  return saved(error);
}

export const removeItem: Action = async (_, form) => {
  const { db } = await requireMember("/");
  const input = read(z.object({ table: z.enum(["categories", "bills", "goals", "debts", "savings"]), id }), form);
  if (!input.success) return failed;
  if (input.data.table === "savings") {
    // Deleting takes its transfers with it. That must never take someone's salary, or change a third account.
    const [into, onward] = await Promise.all([
      db.from("transactions").select("id").eq("to_savings_id", input.data.id).neq("kind", "adjustment").limit(1),
      db.from("transactions").select("id").eq("savings_id", input.data.id).neq("to_savings_id", input.data.id).limit(1),
    ]);
    if (into.error || onward.error) return failed;
    if (into.data.length || onward.data.length) return { error: "This account has salary in it, or transfers with another savings account. Deleting it would change your history, so move the money out and keep it." };
  }
  const picture = input.data.table === "goals" ? (await db.from("goals").select("picture_path").eq("id", input.data.id).maybeSingle()).data?.picture_path : null;
  const { error } = await db.from(input.data.table).delete().eq("id", input.data.id);
  if (!error) await deleteReceipt(db, picture);
  return saved(error);
};
