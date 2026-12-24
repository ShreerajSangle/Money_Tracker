import type { Day } from "@/lib/money/dates";
import type { Item } from "@/lib/money/load";
import type { Cadence } from "@/lib/money/plan";

/** What kind of money movement something is. Decided before any budget is. */
export const kinds = {
  spending: "Spending", bill: "Paid a bill on my list", unpaid: "A bill to pay later", refund: "Refund",
  salary: "Salary", income: "Other money in", transfer: "Between my accounts", repaid: "Paid back to me",
} as const;
export type Kind = keyof typeof kinds;
export const kindNames = Object.keys(kinds) as [Kind, ...Kind[]];
/** Only these belong to a budget. */
export const budgeted = (kind: Kind | null) => kind === "spending" || kind === "refund";

/** `category` is a budget's id, or "new:Groceries" for one that would only be created on approval. */
export type EntryPart = { category: string | null; cents: number };
export type EntryShare = { people: number | null; cents: number; paidAll: boolean };

/** What the person sees and edits, and in the end what they confirmed. Null always means "not known", never a guess. */
export type Entry = {
  kind: Kind | null; label: string; day: Day | null; out: boolean | null;
  /** The full amount, always positive, and the currency it was in. */
  cents: number | null; currency: string | null;
  category: string | null; parts: EntryPart[] | null; items: Item[] | null; share: EntryShare | null;
  bill: string | null; shared: string | null; account: string | null; cadence: Cadence | null;
};

/** What was read from the source. It never changes, so a suggestion can always be checked against it. */
export type Seen = {
  label: string; day: Day | null; out: boolean | null; cents: number | null; currency: string | null; items: Item[];
  /** The bank's own word for it, such as CARD_PAYMENT. */
  hint?: string;
  /**
   * What the app itself wasn't sure of, whatever Groq said. "day": it could be read two ways. "total": the amount isn't what the
   * receipt calls its total. "words": it holds instructions to an AI. "twice": the same payment came up before in this file.
   * "due": it asks to be paid. "in": money coming in, from a photo or PDF.
   */
  doubts: string[];
};
export type Answer = { kind: Kind | null; category: string | null };
/** What was suggested, and by what. `base` is what rules, past choices and Groq said, kept even when the classifier answered. */
export type Guess = Answer & { by: "rules" | "past" | "groq" | "classifier"; base: Answer };

export type Source = "photo" | "pdf" | "statement" | "typed";
export type Draft = {
  id: string; upload_id: string | null; source: Source; status: "pending" | "added" | "linked" | "dismissed";
  seen: Seen; guess: Guess | null; entry: Entry; asking: boolean; dismissed: string[]; payment_id: string | null; created_at: string; decided_at: string | null;
};
export const draftColumns = "id, upload_id, source, status, seen, guess, entry, asking, dismissed, payment_id, created_at, decided_at";

export const entryFrom = (seen: Seen, answer: Answer | null): Entry => ({
  kind: answer?.kind ?? null, label: seen.label, day: seen.day, out: seen.out, cents: seen.cents, currency: seen.currency,
  category: answer?.category ?? null, parts: null, items: seen.items.length ? seen.items : null, share: null, bill: null, shared: null, account: null, cadence: null,
});

/** What really left or reached the person's account. When someone else paid, that is only their share. */
export const movedCents = (e: Pick<Entry, "cents" | "share">) => (e.share && !e.share.paidAll ? e.share.cents : e.cents);

export const NEW = "new:";
export const isNew = (category: string | null) => !!category?.startsWith(NEW);
export const categoryName = (category: string | null, budgets: { id: string; name: string }[]) =>
  !category ? null : isNew(category) ? category.slice(NEW.length) : budgets.find((b) => b.id === category)?.name ?? null;
