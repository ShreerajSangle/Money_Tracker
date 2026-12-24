import "server-only";
import type { Money } from "@/lib/money/load";
import { env } from "@/lib/env";
import type { Photos } from "@/components/add-files";
import { train, tryOut, withClassifier, type Example } from "./classifier";
import { categoryName, draftColumns, entryFrom, isNew, type Answer, type Draft, type Entry, type Guess, type Seen } from "./entry";
import { answersSchema, namePrompt, toAnswers } from "./facts";
import { askGroq, Busy } from "./groq";
import { byRules, offered, pastFrom, wordsOf } from "./rules";

const BATCH = 40, REVIEWED = 1000, GIVE_UP_AFTER = 10 * 60_000;

/** Photos and unknown names are only ever sent when the person has switched this on. */
export const canAsk = (m: Money) => !!m.settings.smart_since && !!env.groqKey;
/** "off" is the person's choice to change. "none" means this site has no key. */
export const photosFor = (since: string | null): Photos => (!env.groqKey ? "none" : since ? "on" : "off");

/** Everything this person has approved, newest first. Nobody else's is ever read. */
export async function reviewedBy(db: Money["db"]) {
  const rows: Draft[] = [];
  for (let page = 0; page < 3; page++) {
    const { data, error } = await db.from("drafts").select(draftColumns).eq("status", "added").order("decided_at", { ascending: false }).order("id").range(page * REVIEWED, (page + 1) * REVIEWED - 1);
    if (error) throw new Error("Could not load your earlier choices");
    rows.push(...(data as Draft[]));
    if (data.length < REVIEWED) break;
  }
  return rows;
}

/** A budget that was new when suggested has an id once it's approved. One that was deleted is no use as a suggestion. */
const settle = (category: string | null, budgets: { id: string; name: string }[]) => (isNew(category) ? budgets.find((b) => b.name === categoryName(category, []))?.id ?? category : budgets.some((b) => b.id === category) ? category : null);
const largest = (e: Entry) => e.category ?? [...(e.parts ?? [])].sort((a, b) => b.cents - a.cents)[0]?.category ?? null;

/** Reviewed entries for training and testing, oldest first. Bills are matched by the app, so they teach nothing here. */
export const examplesFrom = (reviewed: Draft[], budgets: { id: string; name: string }[]): Example[] => reviewed
  .filter((d) => d.guess && d.source !== "typed" && d.entry.kind && d.entry.kind !== "bill" && d.entry.kind !== "unpaid")
  .map((d) => ({ seen: d.seen, base: { kind: d.guess!.base.kind, category: settle(d.guess!.base.category, budgets) }, truth: { kind: d.entry.kind, category: settle(largest(d.entry), budgets) } })).reverse();

/** What this person's own history can offer: earlier choices, and their classifier when it has earned its place. */
export async function adviser(m: Money) {
  const reviewed = await reviewedBy(m.db), examples = examplesFrom(reviewed, m.budgets);
  const payments = m.recent.filter((t) => (t.kind === "spending" || t.kind === "refund") && t.category_id).map((t) => ({ label: t.label, out: t.kind === "spending", answer: { kind: t.kind as "spending" | "refund", category: t.category_id } }));
  const past = pastFrom(reviewed.filter((d) => d.entry.kind !== "bill" && d.entry.kind !== "unpaid").map((d) => ({ seen: d.seen, entry: { ...d.entry, category: largest(d.entry) } })), payments)
    .map((p) => ({ ...p, answer: { ...p.answer, category: settle(p.answer.category, m.budgets) } }));
  return { past, model: tryOut(examples).better ? train(examples) : null, places: offered(m.budgets) };
}
export type Adviser = Awaited<ReturnType<typeof adviser>>;

const kindWord: Record<string, string> = { refund: "refund", salary: "salary", income: "other income", transfer: "transfer", repaid: "paid back" };
/** A few earlier choices that share a word with this text, as clues. */
export function cluesFor(text: string, { past, places }: Adviser, most = 8): string[] {
  const words = new Set(wordsOf(text)), lines = new Set<string>();
  for (const p of past) {
    const says = p.answer.category ? categoryName(p.answer.category, places) : kindWord[p.answer.kind ?? ""];
    if (says && p.key.split(" ").some((w) => words.has(w))) lines.add(`${p.key}: ${says}`);
    if (lines.size === most) break;
  }
  return [...lines];
}

export type Row = { source: Draft["source"]; upload_id?: string; ref?: string; payment_id?: string; seen: Seen; guess: Guess | null; entry: Entry; asking: boolean };

/** A draft from a bank line or something typed. Only what rules and past choices can't settle waits for Groq. */
export function draftFrom(m: Money, { past, model }: Adviser, seen: Seen, base: Pick<Row, "source" | "ref">): Row {
  const known = byRules(seen, past, m.budgets, m.savings), answer: Answer = { kind: known?.kind ?? null, category: known?.category ?? null };
  const settled = known && (known.category || (known.kind !== "spending" && known.kind !== "refund"));
  const first: Guess = { ...answer, by: known?.by ?? "rules", base: answer };
  const asking = !settled && canAsk(m), guess = asking ? first : withClassifier(first, seen, model);
  const same = guess.kind === known?.kind;
  return { ...base, seen, guess, asking, entry: { ...entryFrom(seen, guess), currency: seen.currency === "" ? m.settings.currency : seen.currency, account: same ? known?.account ?? null : null } };
}

/** Asks about the entries nothing else could settle, a batch at a time. Returns how long to wait if Groq needs a pause. */
export async function askWaiting(m: Money): Promise<number> {
  const { data, error } = await m.db.from("drafts").select(draftColumns).eq("status", "pending").eq("asking", true).order("created_at").order("id").range(0, BATCH - 1);
  if (error || data.length === 0) return 0;
  const drafts = data as Draft[], advice = await adviser(m), { places, model } = advice;
  const hints = { savings: m.savings.length > 0, owed: m.owed.length > 0, past: cluesFor(drafts.map((d) => d.seen.label).join(" "), advice, 15) };
  const kinds = ["spending", "refund", "salary", "other_income", ...(hints.savings ? ["transfer"] : []), ...(hints.owed ? ["paid_back"] : [])];
  let answers: ReturnType<typeof toAnswers> = null;
  try {
    const list = drafts.map((d, n) => ({ n, name: d.seen.label.slice(0, 80), direction: d.seen.out === null ? "unknown" : d.seen.out ? "out" : "in", amount: d.seen.cents === null ? null : d.seen.cents / 100 }));
    answers = toAnswers(JSON.parse(await askGroq({ model: "text", system: namePrompt(hints), user: JSON.stringify(list), schema: answersSchema(kinds, places.map((p) => p.name)) })), places);
  } catch (e) {
    if (e instanceof Busy) return e.seconds;
    // Try again later, but not for ever. After that it is for the person to say.
    if (drafts.some((d) => Date.now() - Date.parse(d.created_at) < GIVE_UP_AFTER)) return -1;
  }
  await Promise.all(drafts.map(async (d, n) => {
    const said = answers?.get(n), before: Answer = { kind: d.guess?.kind ?? null, category: d.guess?.category ?? null };
    // A kind the rules were sure of stays, and only the budget is filled in.
    const answer: Answer = before.kind ? { kind: before.kind, category: before.category ?? said?.category ?? null } : { kind: said?.kind ?? null, category: said?.category ?? null };
    const guess = withClassifier({ ...answer, by: said?.kind ? "groq" : "rules", base: answer }, d.seen, d.source === "typed" ? null : model);
    // Something typed in already has its kind and amount. Only a budget they already have is offered.
    if (d.source === "typed" && (!guess.category || isNew(guess.category))) { await m.db.from("drafts").delete().eq("id", d.id).eq("asking", true); return; }
    // Only while it's still waiting: anything the person has changed since is theirs.
    await m.db.from("drafts").update({ asking: false, guess, entry: { ...d.entry, kind: guess.kind, category: guess.category } }).eq("id", d.id).eq("status", "pending").eq("asking", true);
  }));
  return data.length === BATCH ? 1 : 0;
}


/** How well suggestions are doing, for the person they belong to. */
export function scoreOf(reviewed: Draft[], payments: { id: string; category_id: string | null; parts: unknown; kind: string }[], budgets: { id: string; name: string }[]) {
  const mine = reviewed.filter((d) => d.guess && d.source !== "typed"), found = new Map(payments.map((p) => [p.id, p]));
  const wasRight = (d: Draft) => d.guess!.kind === d.entry.kind && (d.guess!.kind === "unpaid" || settle(d.guess!.category, budgets) === settle(largest(d.entry), budgets));
  // Filed under something else later, although it was approved here: a mistake that no warning caught.
  const changedLater = mine.filter((d) => { const p = found.get(d.payment_id ?? ""); return p && !p.parts && !d.entry.parts && d.entry.kind === "spending" && (p.kind !== "spending" || p.category_id !== d.entry.category); }).length;
  return { reviewed: mine.length, right: mine.filter(wasRight).length, dismissed: mine.reduce((n, d) => n + d.dismissed.filter((c) => !["day", "split", "currency", "category"].includes(c) && !c.startsWith("in:")).length, 0), changedLater, trial: tryOut(examplesFrom(reviewed, budgets)) };
}
