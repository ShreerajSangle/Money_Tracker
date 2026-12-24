import { starterBudgets } from "@/components/icon-names";
import type { Answer, Draft, Seen } from "./entry";
import { NEW } from "./entry";

type Budget = { id: string; name: string };
type Usual = (typeof starterBudgets)[number]["name"];

/** Which of a person's own budgets already does the job of a usual one, so they aren't offered it twice. */
const covers: Record<Usual, RegExp[]> = {
  "Groceries": [/grocer|supermarket/i, /^food\b/i],
  "Eating out & takeaways": [/eat|takeaway|takeout|restaurant|dining|coffee/i, /^food\b/i],
  "Clothing": [/cloth|shoes|fashion/i],
  "Transport": [/transport|commut|travel|\bcar\b|fuel|\bbus\b/i],
  "Rent": [/\brent\b|mortgage|housing/i, /^home$/i],
  "Utilities": [/utilit|energy|electric|power/i],
  "Household supplies": [/household|supplies/i, /^home$/i],
  "Subscriptions": [/subscri|streaming/i],
  "Entertainment": [/entertain|^fun$|leisure|going out/i],
  "Miscellaneous": [/misc|^other/i],
};
/** One of the usual categories, as the person's own budget for it, or as a new one to be created if they approve it. */
export const usualCategory = (name: Usual, budgets: Budget[]) =>
  budgets.find((b) => b.name.toLowerCase() === name.toLowerCase())?.id ?? covers[name].map((r) => budgets.find((b) => r.test(b.name))?.id).find(Boolean) ?? NEW + name;

/** Everything a payment can be filed under: their own budgets first, then the usual ones they don't have. */
export const offered = (budgets: Budget[]): Budget[] => [
  ...budgets.map(({ id, name }) => ({ id, name })),
  ...starterBudgets.filter((b) => usualCategory(b.name, budgets).startsWith(NEW)).map((b) => ({ id: NEW + b.name, name: b.name })),
];

/** Shops whose name says what they sell. Used only when the person hasn't already decided for themselves. */
const shops: [Usual, RegExp][] = [
  ["Eating out & takeaways", /deliveroo|just ?eat|uber ?\*? ?eats|mcdonald|burger king|\bkfc\b|domino'?s|pizza|starbucks|costa coffee|insomnia coffee|nando|zomato|swiggy|doordash|grubhub|\bcaf[eé]\b|coffee|restaurant|takeaway|\bbakery\b|supermac|chipotle/i],
  ["Subscriptions", /netflix|spotify|disney ?(\+|plus)|amazon prime|prime video|youtube ?premium|icloud|apple\.com\/bill|google one|patreon|audible|now ?tv|dropbox/i],
  ["Groceries", /tesco|\blidl\b|\baldi\b|dunnes|supervalu|\bcentra\b|\bspar\b|sainsbury|\basda\b|morrisons|waitrose|mercadona|carrefour|\brewe\b|edeka|albert heijn|walmart|kroger|whole foods|trader joe|\bdmart\b|grocer|supermarket/i],
  ["Transport", /\buber\b|\bbolt\b|free ?now|leap (?:card|top)|irish rail|iarnr[oó]d|bus [eé]ireann|dublin bus|\bluas\b|\btfl\b|trainline|\blyft\b|circle k|applegreen|\bmaxol\b|parking|taxi/i],
  ["Clothing", /penneys|primark|\bzara\b|\bh ?& ?m\b|uniqlo|\basos\b|tk ?maxx|\bnike\b|\badidas\b/i],
  ["Utilities", /electric ireland|bord g[aá]is|airtricity|energia|irish water|uisce|british gas|octopus energy|thames water|electricity|gas bill|virgin media|vodafone|broadband/i],
  ["Household supplies", /\bikea\b|homebase|\bb ?& ?q\b|woodie'?s|home ?store/i],
  ["Entertainment", /cinema|\bodeon\b|playstation|nintendo|\bxbox\b|steam ?games|ticketmaster|eventbrite/i],
  ["Rent", /\brent\b|landlord|letting/i],
];

const noise = new Set("the and ltd limited plc inc llc gmbh dac store stores shop payment payments card visa debit credit purchase pos contactless online www com net org ref from transfer sent received via apple google pay".split(" "));
/** The words that identify a shop or person: "TESCO STORES 4123 DUBLIN" becomes tesco, dublin. */
export const wordsOf = (label: string) => label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2 && !noise.has(w));
export const merchantKey = (label: string) => wordsOf(label).slice(0, 3).join(" ") || label.trim().toLowerCase();
/** Whether two names could be the same place, however each was written. */
export function alike(a: string, b: string) {
  const [x, y] = [wordsOf(a), wordsOf(b)], [i, j] = [x.join(""), y.join("")];
  return x.some((w) => w.length > 3 && y.includes(w)) || (i.length > 3 && j.length > 3 && (i.includes(j) || j.includes(i)));
}

const savingsWords = /\b(savings?|pocket|vault|piggy ?bank|own account|between accounts)\b/i;
/** Which of the person's own savings accounts a payment names, if any. */
export const ownAccount = (label: string, savings: Budget[]) => savings.find((s) => alike(s.name, label))?.id ?? (savingsWords.test(label) && savings.length === 1 ? savings[0].id : null);
export const looksLikeTransfer = (label: string, savings: Budget[]) => savings.length > 0 && (savingsWords.test(label) || savings.some((s) => alike(s.name, label)));
export const looksLikeRefund = (label: string) => /\b(refund(ed)?|reversal|chargeback|returned? goods)\b/i.test(label);
export const looksLikeSalary = (label: string) => /\b(salary|payroll|wages?|payslip)\b/i.test(label);

/** Choices made earlier for the same name, newest first. */
export type Past = { key: string; out: boolean | null; answer: Answer };
export const pastFrom = (drafts: Pick<Draft, "seen" | "entry">[], payments: { label: string; out: boolean; answer: Answer }[]): Past[] => [
  ...drafts.map((d) => ({ key: merchantKey(d.seen.label), out: d.seen.out, answer: { kind: d.entry.kind, category: d.entry.category } })),
  ...payments.map((p) => ({ key: merchantKey(p.label), out: p.out, answer: p.answer })),
];
/** The choice made most often lately. A tie goes to the newest. */
export function byPast(seen: Seen, past: Past[]): Answer | null {
  const key = merchantKey(seen.label), mine = past.filter((p) => p.key === key && (p.out === null || seen.out === null || p.out === seen.out) && p.answer.kind).slice(0, 9);
  const votes = new Map<string, { n: number; answer: Answer }>();
  for (const { answer } of mine) { const k = `${answer.kind} ${answer.category}`, v = votes.get(k); if (v) v.n++; else votes.set(k, { n: 1, answer }); }
  return [...votes.values()].sort((a, b) => b.n - a.n)[0]?.answer ?? null;
}

/**
 * The part that needs no AI. Words that say what a movement is come first, then what this person chose before,
 * then well-known shops. Null fields are left for Groq, or for the person.
 */
export function byRules(seen: Seen, past: Past[], budgets: Budget[], savings: Budget[]): (Answer & { by: "rules" | "past"; account: string | null }) | null {
  const text = `${seen.label} ${seen.hint ?? ""}`, account = ownAccount(seen.label, savings), says = (kind: Answer["kind"], category: string | null = null) => ({ kind, category, by: "rules" as const, account: kind === "transfer" ? account : null });
  if (seen.out !== null && looksLikeTransfer(seen.label, savings)) return says("transfer");
  const before = byPast(seen, past), shop = shops.find(([, r]) => r.test(seen.label))?.[0];
  if (seen.out === false) {
    if (looksLikeRefund(text)) return says("refund", before?.kind === "refund" ? before.category : byPast({ ...seen, out: true }, past)?.category ?? (shop ? usualCategory(shop, budgets) : null));
    if (looksLikeSalary(text)) return says("salary");
    return before ? { ...before, by: "past", account: null } : null;
  }
  if (before) return { ...before, by: "past", account: null };
  if (shop && seen.out) return says("spending", usualCategory(shop, budgets));
  // A card payment is certainly spending, even when what it was for isn't clear.
  return seen.out && /card[ _]?payment/i.test(seen.hint ?? "") ? says("spending") : null;
}
