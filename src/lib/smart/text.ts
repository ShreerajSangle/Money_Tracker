import { addDays, daysBetween, type Day } from "@/lib/money/dates";
import { parseAmount } from "@/lib/money/parse";

/** "-1,234.50", "1.234,50-", "(12.00)" or "−€4" as cents with a sign. Null when it isn't an amount. */
export function signedAmount(text: string): number | null {
  const t = text.trim().replace(/[−–]/g, "-").replace(/\s?(EUR|GBP|USD|CAD|AUD|NZD|INR|CR|DR)\s?/gi, "");
  const minus = /^\(.*\)$/.test(t) || /^[€£$₹]?\s?-|-$/.test(t), cents = parseAmount(t.replace(/[()+-]/g, ""));
  return cents === null ? null : minus && cents ? -cents : cents;
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y: number, m: number, d: number): Day | null => {
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return m >= 1 && m <= 12 && d >= 1 && y > 1999 && y < 2100 && new Date(`${day}T00:00:00Z`).getUTCDate() === d ? day : null;
};
const known = (day: Day | null) => (day ? { day, sure: true } : null);
const fullYear = (y: string) => Number(y) + (y.length < 3 ? 2000 : 0);

/**
 * Reads a date however it is written. `sure` is false when 05/06 could be either way round, or when a missing
 * year had to be worked out and isn't obvious. `order` settles it when the whole file shows which way it is.
 * `said` is set when a screen only says "Today" or "Yesterday", which depends on when the picture was taken.
 */
export function readDay(text: string, today: Day, order?: "dmy" | "mdy"): { day: Day; sure: boolean; said?: true } | null {
  const t = text.trim().toLowerCase();
  let m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return known(real(+m[1], +m[2], +m[3]));
  m = t.match(/(?<!\d)(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const y = fullYear(m[3]), dmy = real(y, +m[2], +m[1]), mdy = real(y, +m[1], +m[2]);
    if (order) return known(order === "dmy" ? dmy : mdy);
    if (dmy && mdy && dmy !== mdy) return { day: dmy > today && mdy <= today ? mdy : dmy, sure: false };
    return known(dmy ?? mdy);
  }
  const word = `(${months.join("|")})[a-z]*`;
  const named = t.match(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[-/. ]*(?:of )?${word}\\.?,?[-/. ]*(\\d{4}|'?\\d{2}(?![:\\d]))?`)) ?? (() => { const x = t.match(new RegExp(`${word}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?!\\d),? ?(\\d{4})?`)); return x && [x[0], x[2], x[1], x[3]]; })();
  if (!named) { const said = t.match(/\b(today|yesterday)\b/); return said && { day: said[1] === "today" ? today : addDays(today, -1), sure: true, said: true }; }
  const d = +named[1]!, month = months.indexOf(named[2]!) + 1;
  if (named[3]) return known(real(fullYear(named[3].replace("'", "")), month, d));
  // No year shown. Take the nearest, and only trust it when nothing else is close.
  const nearest = [-1, 0, 1].map((n) => real(+today.slice(0, 4) + n, month, d)).filter((x): x is Day => !!x).sort((a, b) => Math.abs(daysBetween(a, today)) - Math.abs(daysBetween(b, today)))[0];
  return nearest ? { day: nearest, sure: nearest >= addDays(today, -60) && nearest <= addDays(today, 60) } : null;
}

const headingShape = new RegExp(`^(?:today|yesterday|\\d{1,2}(?:st|nd|rd|th)? (?:${months.join("|")})[a-z]*\\.?,?(?: \\d{4})?|(?:${months.join("|")})[a-z]*\\.? \\d{1,2}(?:st|nd|rd|th)?,?(?: \\d{4})?|\\d{1,4}[-/.]\\d{1,2}[-/.]\\d{2,4})$`);
/** A line of a bank screen that is only a day, perhaps with that day's total, and stands for everything under it. */
export function headingDay(line: string, today: Day) {
  const bare = line.trim().toLowerCase().replace(/\s+[-+−–]?\s?[€£$₹]?\s?\d[\d,.]*[.,]\d{2}$/, "")
    .replace(/^(?:today|yesterday),?\s+(?=\S*\d)/, "").replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/, "").trim();
  return headingShape.test(bare) ? readDay(bare, today) : null;
}

/** Which way round the dates in a file are written, or undefined when it can't be told. */
export function dateOrder(texts: string[]): "dmy" | "mdy" | undefined {
  const pairs = texts.map((t) => t.match(/^\s*(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/)).filter((m) => !!m);
  if (pairs.some((m) => +m[1] > 12)) return "dmy";
  if (pairs.some((m) => +m[2] > 12)) return "mdy";
  // Statements run in date order, so the way round that doesn't jump about is the right one.
  const steady = (order: "dmy" | "mdy") => { const days = texts.map((t) => readDay(t, "2026-01-01", order)?.day ?? ""); return days.every((d, i) => !i || d >= days[i - 1]) || days.every((d, i) => !i || d <= days[i - 1]); };
  const [dmy, mdy] = [steady("dmy"), steady("mdy")];
  return pairs.length > 2 && dmy !== mdy ? (dmy ? "dmy" : "mdy") : undefined;
}

/** Card and account numbers aren't needed to understand a payment, so they are hidden before the text is sent on. */
export const hideNumbers = (text: string) => text
  .replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, "[hidden]")
  .replace(/(?<![\d.,])(?:\d[ -]?){11,18}\d(?![\d.,]\d)/g, "[hidden]");

const totalLine = /^\W*(?:grand |order |sale |net )?total\b(?! (?:items?|savings?|saved|vat|tax|points|discount))|\b(?:amount (?:due|paid|payable)|total (?:due|paid|to pay)|charged|balance to pay)\b/i;
/** What the text itself calls the total, from that line or the one under it. */
export function totalsIn(text: string): Set<number> {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return new Set(lines.flatMap((l, i) => { if (!totalLine.test(l)) return []; const here = [...amountsIn(l)]; return here.length ? here : /^\D*[\d.,]+\D*$/.test(lines[i + 1] ?? "") ? [...amountsIn(lines[i + 1])] : []; }));
}

/** Words meant for the AI, not for a customer. A receipt has no reason to say any of this. */
export const talksToAi = (text: string) => {
  const flat = text.replace(/\s+/g, " ");
  return /\b(ignore|disregard|forget|override|bypass)\b.{0,50}\b(instructions?|rules|prompts?|previous|earlier|above)\b/i.test(flat)
    || /^\s*(system|assistant|developer|note to (?:the )?(?:ai|model|reader))\s*[:>]\s*\w+ \w+/im.test(text) || /\b(language model|system prompt|ai (?:model|assistant|system))\b/i.test(flat)
    || /\b(record|enter|add|log|classify|treat|mark|report|set)\b.{0,40}\b(salary|income|refund|transfer|total)\b.{0,20}\b(of|as|to|is)\b\W{0,3}\d/i.test(flat);
};

/** A bill that asks to be paid, with nothing saying it has been. */
export const asksToBePaid = (text: string) => /\b(please pay|pay by|payment due|amount due|due date|due by|total due)\b/i.test(text) && !/\b(paid|payment received|thank you for (?:your )?payment)\b/i.test(text);

const signs: [string, RegExp][] = [["EUR", /€|\bEUR\b/i], ["GBP", /£|\bGBP\b/i], ["INR", /₹|\bINR\b/i], ["USD", /\bUSD\b|\bUS\$/i], ["CAD", /\bCAD\b/], ["AUD", /\bAUD\b/], ["NZD", /\bNZD\b/]];
/** The one currency a text shows. A bare $ could be several, so it stays "$" unless the person uses one of them. */
export function currencyIn(text: string, own?: string): string | null {
  const found = signs.filter(([, r]) => r.test(text)).map(([code]) => code);
  if (/\$/.test(text) && !found.some((c) => /USD|CAD|AUD|NZD/.test(c))) found.push(own && /USD|CAD|AUD|NZD/.test(own) ? own : "$");
  return found.length === 1 ? found[0] : null;
}

/** Every amount written in a text, so one that isn't there can be refused. */
export const amountsIn = (text: string) => new Set([...text.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => parseAmount(m[0])).filter((c) => c !== null));
