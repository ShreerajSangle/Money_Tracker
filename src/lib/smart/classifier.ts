import { kindNames, type Answer, type Guess, type Kind, type Seen } from "./entry";
import { wordsOf } from "./rules";

/** One reviewed entry: what was there, what rules, past choices and Groq said, and what the person confirmed. */
export type Example = { seen: Pick<Seen, "label" | "out" | "cents" | "hint" | "items">; base: Answer; truth: Answer };
export const MIN_EXAMPLES = 200;
/** A mistake here changes what counts as earned or spent, not just which budget it is in. */
const costly = new Set<Kind | null>(["salary", "transfer", "refund", "repaid"]);

function features(s: Example["seen"]) {
  const size = s.cents === null ? "?" : String(Math.floor(Math.log2(s.cents / 100 + 1)));
  return [...wordsOf(s.label), ...s.items.slice(0, 30).flatMap((i) => wordsOf(i.name)), `out:${s.out}`, `size:${size}`, ...(s.hint ? [`hint:${s.hint.toLowerCase()}`] : [])];
}

/** Naive Bayes: counts how often each word appears with each answer. Small, quick, and made again each time from one person's own entries. */
function learn(rows: { words: string[]; answer: string }[]) {
  const totals = new Map<string, { n: number; words: number; count: Map<string, number> }>(), known = new Set<string>();
  for (const { words, answer } of rows) {
    const t = totals.get(answer) ?? { n: 0, words: 0, count: new Map() };
    t.n++;
    for (const w of words) { t.count.set(w, (t.count.get(w) ?? 0) + 1); t.words++; known.add(w); }
    totals.set(answer, t);
  }
  return (words: string[]) => {
    let best: string | null = null, most = -Infinity;
    for (const [answer, t] of totals) {
      const score = words.filter((w) => known.has(w)).reduce((n, w) => n + Math.log(((t.count.get(w) ?? 0) + 1) / (t.words + known.size)), Math.log(t.n / rows.length));
      if (score > most) { most = score; best = answer; }
    }
    return best;
  };
}

/** The kind of movement first, then the budget, as everywhere else. */
export function train(examples: Example[]): (seen: Example["seen"]) => Answer {
  const rows = examples.filter((e) => e.truth.kind).map((e) => ({ words: features(e.seen), truth: e.truth }));
  const kind = learn(rows.map((r) => ({ words: r.words, answer: r.truth.kind! })));
  const category = learn(rows.filter((r) => r.truth.category).map((r) => ({ words: r.words, answer: `${r.truth.kind} ${r.truth.category}` })).filter((r) => /^(spending|refund) /.test(r.answer)));
  return (seen) => {
    const words = features(seen), k = kind(words) as Kind | null;
    if (!k || !kindNames.includes(k)) return { kind: null, category: null };
    return { kind: k, category: k === "spending" || k === "refund" ? category(words)?.replace(/^\w+ /, "") ?? null : null };
  };
}

const wrong = (a: Answer, truth: Answer) => a.kind !== truth.kind || (a.category ?? null) !== (truth.category ?? null);
const costlyWrong = (a: Answer, truth: Answer) => a.kind !== truth.kind && (costly.has(a.kind) || costly.has(truth.kind));

export type Trial = { reviewed: number; tested: number; baseMistakes: number; mistakes: number; baseCostly: number; costly: number; better: boolean };
/**
 * Learns from the older entries and is tested on the newest 30%, which it hasn't seen. It is only used when it makes
 * fewer mistakes there, and no more of the ones that would distort what was earned or spent. `examples` run oldest first.
 */
export function tryOut(examples: Example[]): Trial {
  const cut = Math.floor(examples.length * 0.7), test = examples.slice(cut), result = { reviewed: examples.length, tested: test.length, baseMistakes: 0, mistakes: 0, baseCostly: 0, costly: 0, better: false };
  if (examples.length < MIN_EXAMPLES) return { ...result, tested: 0 };
  const answer = train(examples.slice(0, cut));
  for (const e of test) {
    const a = answer(e.seen);
    if (wrong(e.base, e.truth)) result.baseMistakes++;
    if (wrong(a, e.truth)) result.mistakes++;
    if (costlyWrong(e.base, e.truth)) result.baseCostly++;
    if (costlyWrong(a, e.truth)) result.costly++;
  }
  return { ...result, better: result.mistakes < result.baseMistakes && result.costly <= result.baseCostly };
}

/** The first answer is always kept beside the classifier's, so the two can go on being compared fairly. */
export const withClassifier = (guess: Guess, seen: Seen, model: ReturnType<typeof train> | null): Guess => {
  const better = model?.(seen);
  return better?.kind ? { ...better, by: "classifier", base: guess.base } : guess;
};
