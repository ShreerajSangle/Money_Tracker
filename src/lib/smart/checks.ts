import { daysBetween, type Day } from "@/lib/money/dates";
import { shortDay, type MoneyText } from "@/lib/money/format";
import type { Movement } from "@/lib/money/load";
import type { Cadence } from "@/lib/money/plan";
import { budgeted, categoryName, movedCents, type Draft, type Entry } from "./entry";
import { alike, looksLikeRefund, looksLikeTransfer, ownAccount } from "./rules";

/**
 * A likely mistake, in words, with what to do about it. Worked out fresh each time from the records, so it can't go stale.
 * `fix` is a button. Without `ok`, it can't be waved away: something is missing that only the person knows.
 */
export type Warning = { code: string; text: string; fix?: { do: "link" | "merge" | "bill" | "transfer" | "repaid" | "refund" | "edit" | "discard" | "one-budget"; id?: string; text: string }; ok?: string };

export type Known = {
  today: Day; openedOn: Day; currency: string; money: MoneyText;
  /** Confirmed payments around the same dates and over the last ten weeks. */
  payments: Movement[];
  /** Payments that came from a bank statement. The bank never lists one payment twice. */
  fromStatement: Set<string>;
  /** Whole amount that left for a shared payment, by its id. */
  lent: Map<string, number>;
  budgets: { id: string; name: string }[]; savings: { id: string; name: string; addedOn: Day }[];
  bills: { id: string; name: string; cents: number; next: Day; cadence: Cadence }[];
  owed: { shared_id: string; label: string; occurred_on: Day; total_cents: number; people: number | null; owed_cents: number }[];
};

const MIN_HISTORY = 8, UNUSUAL = 3, SMALL = 1000;
const near = (a: Day, b: Day, days: number) => Math.abs(daysBetween(a, b)) <= days;

const leftBank = (t: Movement, lent: Map<string, number>) => Math.abs(t.delta_cents) + (lent.get(t.id) ?? 0);
/** Whether a confirmed payment is the kind of thing a draft could be another copy of. */
const comparable = (t: Movement) => ["spending", "refund", "bill", "debt", "income", "savings", "repaid"].includes(t.kind);
const goesOut = (t: Movement) => (t.kind === "savings" ? t.bank_cents < 0 : t.delta_cents < 0);

type Side = { label: string; day: Day; category: string | null; kind: string | null };
const own = (kind: string | null) => kind === "transfer" || kind === "savings";
/** Same amount already. Alike in name, or in budget, or on the same day with nothing known that sets them apart. */
const samePayment = (a: Side, b: Side) => near(a.day, b.day, 3) && (alike(a.label, b.label) || (own(a.kind) && own(b.kind)) || (!!a.category && a.category === b.category)
  || (a.day === b.day && (!a.category || !b.category) && (!a.kind || !b.kind || own(a.kind) === own(b.kind))));

/** The confirmed payment a draft most looks like. Never acted on without the person saying so. */
export function twin(d: Draft, known: Known): Movement | null {
  const { entry: e } = d, moved = movedCents(e);
  if (moved === null || !e.day || e.kind === "unpaid") return null;
  return known.payments.filter((t) => comparable(t) && !(d.source === "statement" && known.fromStatement.has(t.id))
    && !d.dismissed.includes(`same:${t.id}`) && [leftBank(t, known.lent), Math.abs(t.delta_cents), t.total_cents].some((c) => c === moved || c === e.cents)
    && (e.out === null || goesOut(t) === e.out)
    && samePayment({ label: t.label, day: t.occurred_on, category: t.category_id, kind: t.kind }, { ...e, day: e.day! }))
    .sort((a, b) => Number(alike(b.label, e.label)) - Number(alike(a.label, e.label)) || Math.abs(daysBetween(a.occurred_on, e.day!)) - Math.abs(daysBetween(b.occurred_on, e.day!)))[0] ?? null;
}
/** Another draft waiting for review that looks like the same payment, such as a receipt and its line on the statement. */
export function twinDraft(d: Draft, others: Draft[]): Draft | null {
  const { entry: e } = d, moved = movedCents(e);
  if (moved === null || !e.day || e.kind === "unpaid" || d.source === "statement") return null;
  return others.find((o) => o.id !== d.id && !d.dismissed.includes(`same:${o.id}`) && !o.dismissed.includes(`same:${d.id}`) && o.entry.kind !== "unpaid" && o.entry.day !== null
    // Two photos: only the later one asks. Two payments in one picture are two payments.
    && (o.source === "statement" || (o.upload_id !== d.upload_id && o.created_at < d.created_at))
    && movedCents(o.entry) === moved && (e.out === null || o.entry.out === null || o.entry.out === e.out)
    && samePayment({ ...o.entry, day: o.entry.day }, { ...e, day: e.day! })) ?? null;
}

/** The bill a payment probably pays: the same name, and not wildly different in size. */
const billFor = (label: string, cents: number, known: Known) => known.bills.find((b) => alike(b.name, label) && cents <= b.cents * 3 && cents * 3 >= b.cents);
/** A shared cost whose missing share is exactly this much. */
const costFor = (cents: number, day: Day, known: Known) => known.owed.find((o) => o.occurred_on <= day && (o.owed_cents === cents || (!!o.people && Math.abs(o.total_cents / o.people - cents) < 1 && cents <= o.owed_cents)));
/** The last time something with this name was shared with other people. */
const sharedBefore = (label: string, known: Known, not?: string) => known.payments.find((t) => t.id !== not && (t.kind === "spending" || t.kind === "bill") && t.total_cents !== null && alike(t.label, label));

function median(list: number[]) { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
/** Only against the person's own history, and only when there is enough of it. Unusual isn't the same as wrong. */
function unusual(cents: number, category: string | null, day: Day, known: Known, not?: string): string | null {
  if (!category) return null;
  const before = known.payments.filter((t) => t.id !== not && t.kind === "spending" && t.category_id === category && t.occurred_on <= day).map((t) => -t.delta_cents);
  if (before.length < MIN_HISTORY) return null;
  const usual = median(before);
  return cents > usual * UNUSUAL && cents > Math.max(...before)
    ? `Higher than usual for ${categoryName(category, known.budgets)}. Your last ${before.length} were around ${known.money(Math.round(usual))}, and none was over ${known.money(Math.max(...before))}. It may well be right.` : null;
}

/** What is missing, what doesn't add up, and what is probably a mistake. A draft with none of these is ready. */
export function checkDraft(d: Draft, known: Known, others: Draft[] = []): Warning[] {
  const { entry: e, seen } = d, { money } = known, list: Warning[] = [], add = (w: Warning) => { if (!w.ok || !d.dismissed.includes(w.code)) list.push(w); };
  const edit = (text: string) => ({ do: "edit" as const, text }), later = e.kind === "unpaid";

  const copy = twin(d, known), other = copy ? null : twinDraft(d, others);
  if (copy) add({ code: `same:${copy.id}`, text: `Looks like ${copy.label}, ${money(leftBank(copy, known.lent))} on ${shortDay(copy.occurred_on)}, which you already have.`, fix: { do: "link", id: copy.id, text: "Same payment" }, ok: "Different" });
  if (other) add({ code: `same:${other.id}`, text: `Looks like the same payment as ${other.entry.label}, ${money(movedCents(other.entry)!)} on ${shortDay(other.entry.day!)}, ${other.source === "statement" ? "from your statement" : "from another photo"}.`, fix: { do: "merge", id: other.id, text: "Same payment" }, ok: "Different" });

  if (e.cents === null) add({ code: "amount", text: "The amount couldn’t be read.", fix: edit("Enter it") });
  if (!e.day) { if (!later) add({ code: "day", text: "The date couldn’t be read.", fix: edit("Enter it") }); else add({ code: "day", text: "There’s no due date.", fix: edit("Enter it") }); }
  else if (seen.doubts.includes("day") && e.day === seen.day) add({ code: "day", text: `The date can be read two ways. Is it ${shortDay(e.day)}?`, fix: edit("Change it"), ok: "Yes" });
  else if (seen.doubts.includes("said") && e.day === seen.day && e.day >= known.openedOn) add({ code: "day", text: `The screen says “Today” or “Yesterday”, not a date. Was it ${shortDay(e.day)}?`, fix: edit("Change it"), ok: "Yes" });
  else if (!later && e.day > known.today) add({ code: "day", text: "This date hasn’t come yet. Check it, or make it a bill to pay later.", fix: edit("Change it") });
  else if (!later && e.day < known.openedOn) add({ code: "day", text: `This is from before ${shortDay(known.openedOn)}, so it’s already in your opening balance.`, fix: { do: "discard", text: "Discard it" } });
  else if (d.source === "statement" && e.day === known.openedOn) add({ code: "first-day", text: "This was on the day you entered your opening balance. If it was already in that balance, discard it.", fix: { do: "discard", text: "Discard it" }, ok: "Count it" });
  if (e.currency && e.currency !== known.currency) add({ code: "currency", text: `This is in ${e.currency}, and you use ${known.currency}. Enter what it came to in ${known.currency}.`, fix: edit("Enter it") });
  else if (!e.currency) add({ code: "currency", text: `No currency was shown. Is it in ${known.currency}?`, fix: edit("Change it"), ok: "Yes" });

  if (seen.doubts.includes("words")) add({ code: "words", text: "This file has words in it that try to steer the AI. Check every part of this against it.", fix: { do: "discard", text: "Discard it" }, ok: "I’ve checked it" });
  if (seen.doubts.includes("twice")) add({ code: "twice", text: "The same payment came up twice in this file.", fix: { do: "discard", text: "Discard this one" }, ok: "It was two payments" });
  if (seen.doubts.includes("total") && e.cents !== null && e.cents === seen.cents) add({ code: `total:${e.cents}`, text: `${money(e.cents)} isn’t the total written on it.`, fix: edit("Change it"), ok: "The amount is right" });
  if (seen.doubts.includes("due") && e.kind === "spending") add({ code: "due", text: "This looks like a bill you still have to pay.", fix: edit("Change it"), ok: "It’s paid" });

  const priced = e.items?.filter((i) => i.cents !== null) ?? [];
  if (e.items && e.cents !== null && priced.length === e.items.length && priced.length > 0) {
    const added = priced.reduce((n, i) => n + i.cents!, 0), sum = e.kind === "refund" ? Math.abs(added) : added; // a refund lists its items below zero
    if (Math.abs(sum - e.cents) > 2) add({ code: `sum:${e.cents}`, text: `The items add up to ${money(sum)}, but the total says ${money(e.cents)}.`, fix: edit("Check it"), ok: "The total is right" });
  }
  if (e.parts && e.cents !== null) {
    const sum = e.parts.reduce((n, p) => n + p.cents, 0);
    if (sum !== e.cents) add({ code: "parts", text: `The split comes to ${money(sum)}, not ${money(e.cents)}.`, fix: edit("Fix the split") });
    else add({ code: "split", text: `Its items belong to different budgets: ${e.parts.map((p) => `${categoryName(p.category, known.budgets) ?? "No budget"} ${money(p.cents)}`).join(", ")}. Split it like this?`, fix: { do: "one-budget", text: "Keep one budget" }, ok: "Yes, split it" });
  }
  if (e.share && e.cents !== null && e.share.cents >= e.cents) add({ code: "share", text: "Your share should be less than the full amount.", fix: edit("Fix the share") });

  if (!e.kind) { add({ code: "kind", text: d.asking ? "Still working out what this is." : e.out === false ? "What was this money for? It isn’t clear." : "It isn’t clear what this was.", fix: edit("Choose") }); return list; }
  if (e.out !== null && !later && e.out !== (e.kind === "transfer" ? e.out : ["spending", "bill"].includes(e.kind))) add({ code: "way", text: e.out ? "This money went out, but it’s marked as money coming in." : "This money came in, but it’s marked as money going out.", fix: edit("Fix it") });
  if (budgeted(e.kind) && !e.category && !e.parts) add({ code: "category", text: d.asking ? "Still working out the budget." : "Which budget is this for? It isn’t clear.", fix: edit("Choose"), ok: "No budget" });

  // A wrong one would lift the balance, so money coming in from a photo is never approved in bulk without a look.
  if (seen.doubts.includes("in") && e.cents !== null && ["salary", "income", "refund"].includes(e.kind)) add({ code: `in:${e.kind}:${e.cents}`, text: `Did you receive ${money(e.cents)} as ${e.kind === "salary" ? "salary" : e.kind === "refund" ? "a refund" : "other income"}?`, fix: edit("Change it"), ok: "Yes" });

  if (e.kind === "transfer" && !known.savings.some((s) => s.id === e.account)) add({ code: "account", text: known.savings.length ? `Which account did it ${e.out === false ? "come from" : "go to"}?` : "Add your savings account in Bills first, or choose something else.", fix: edit("Choose") });
  const kept = e.kind === "transfer" && known.savings.find((s) => s.id === e.account);
  if (kept && e.day && e.day < kept.addedOn) add({ code: "early", text: `You added ${kept.name} on ${shortDay(kept.addedOn)} with what it held then, so this may already be in its balance.`, fix: { do: "discard", text: "Discard it" }, ok: "Count it" });
  if (e.kind === "bill" && !known.bills.some((b) => b.id === e.bill)) add({ code: "bill", text: "Which bill did this pay?", fix: edit("Choose") });
  if (e.kind === "repaid") {
    const cost = known.owed.find((o) => o.shared_id === e.shared);
    const likely = !cost && e.cents !== null && e.day ? costFor(e.cents, e.day, known) : undefined;
    if (likely) add({ code: "shared", text: `Is this for ${likely.label}? ${money(likely.owed_cents)} is still owed on it.`, fix: { do: "repaid", id: likely.shared_id, text: "Yes, for that" } });
    else if (!cost) add({ code: "shared", text: known.owed.length ? "Which shared cost is this for?" : "Nobody owes you anything here. Choose something else.", fix: edit("Choose") });
    else if (e.cents !== null && e.cents > cost.owed_cents) add({ code: "shared", text: `Only ${money(cost.owed_cents)} is still owed on ${cost.label}.`, fix: edit("Fix it") });
  }
  if (later && !e.bill) { const b = known.bills.find((b) => alike(b.name, e.label)); if (b) add({ code: `bill:${b.id}`, text: `You already have ${b.name} on your bills list. Update its amount?`, fix: { do: "bill", id: b.id, text: "Update it" }, ok: "It’s another bill" }); }

  if (e.cents !== null && e.day && !copy && !other) for (const w of wrongKind({ id: d.id, kind: e.kind, label: e.label, cents: e.cents, day: e.day, shared: !!e.share }, known)) add(w);
  if (e.kind === "spending" && e.cents !== null && e.day && !copy && !other) { const text = unusual(e.share?.cents ?? e.cents, e.category, e.day, known); if (text) add({ code: "unusual", text, fix: edit("Check it"), ok: "It’s right" }); }
  return list;
}

/** Patterns that usually mean the wrong kind was chosen. The same for drafts and for confirmed payments. */
function wrongKind(x: { id: string; kind: Entry["kind"]; label: string; cents: number; day: Day; shared: boolean }, known: Known): Warning[] {
  const { money } = known;
  if (x.kind === "spending" && looksLikeTransfer(x.label, known.savings)) {
    const account = ownAccount(x.label, known.savings);
    return [{ code: "as-transfer", text: `This looks like money moved to ${known.savings.find((s) => s.id === account)?.name ?? "your savings"}. That isn’t spending.`, fix: account ? { do: "transfer", id: account, text: "Make it a transfer" } : { do: "edit", text: "Change it" }, ok: "It’s spending" }];
  }
  if (x.kind === "spending" && !x.shared) {
    const bill = billFor(x.label, x.cents, known);
    if (bill) return [{ code: `bill:${bill.id}`, text: `Is this your ${bill.name} bill? Linking them stops it counting twice.`, fix: { do: "bill", id: bill.id, text: "Yes, it’s that bill" }, ok: "No" }];
    const before = sharedBefore(x.label, known, x.id);
    if (before && x.cents > -before.delta_cents * 1.5) return [{ code: "whole", text: `You shared ${before.label} last time, and your part was ${money(-before.delta_cents)}. Is ${money(x.cents)} the full cost?`, fix: { do: "edit", text: "Share this cost" }, ok: "It’s all mine" }];
  }
  if (x.kind === "salary" || x.kind === "income") {
    if (looksLikeRefund(x.label)) return [{ code: "as-refund", text: "This looks like a refund. It should come off your spending, not count as money earned.", fix: { do: "refund", text: "Make it a refund" }, ok: "It’s income" }];
    const cost = costFor(x.cents, x.day, known);
    if (cost) return [{ code: `as-repaid:${cost.shared_id}`, text: `${money(x.cents)} is what you’re owed for ${cost.label}. Is this someone paying you back?`, fix: { do: "repaid", id: cost.shared_id, text: "Yes, paid back" }, ok: "It’s income" }];
  }
  return [];
}

/** The same checks for something already recorded. Nothing changes unless the person presses a fix. */
export function checkPayment(t: Movement, known: Known): Warning[] {
  const list: Warning[] = [], add = (w: Warning) => { if (!t.dismissed.includes(w.code)) list.push(w); }, cents = Math.abs(t.delta_cents);
  if (t.kind === "spending") {
    // The later of the two asks. Small amounts repeat naturally, like two bus fares.
    const copy = cents >= SMALL && known.payments.find((o) => o.id !== t.id && (o.kind === "spending" || o.kind === "bill") && o.delta_cents === t.delta_cents && near(o.occurred_on, t.occurred_on, 1) && alike(o.label, t.label)
      && !(known.fromStatement.has(o.id) && known.fromStatement.has(t.id)) && !o.dismissed.includes(`same:${t.id}`) && known.payments.indexOf(o) > known.payments.indexOf(t));
    if (copy) add({ code: `same:${copy.id}`, text: `The same as ${copy.label}, ${known.money(cents)} on ${shortDay(copy.occurred_on)}? If it was entered twice, delete this one.`, ok: "Both are right" });
    const text = unusual(cents, t.category_id, t.occurred_on, known, t.id);
    if (text) add({ code: "unusual", text, ok: "It’s right" });
  }
  if (t.kind === "spending" || (t.kind === "income" && !t.to_savings_id)) for (const w of wrongKind({ id: t.id, kind: t.kind, label: t.label, cents, day: t.occurred_on, shared: t.total_cents !== null }, known)) add(w);
  return list;
}
