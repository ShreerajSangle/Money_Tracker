import type { Day } from "./dates";

/** The shapes behind the pictures: marks, rings and countdowns. No money is worked out here. */

/** Shares out a hundred marks, each standing for 1% of `whole`. Rounded so they add up, and nothing real is left without one. */
export function marksOf<T extends { cents: number }>(parts: T[], whole: number): (T & { marks: number })[] {
  const sum = parts.reduce((n, p) => n + Math.max(0, p.cents), 0), of = Math.max(whole, sum);
  if (whole <= 0) return parts.map((p) => ({ ...p, marks: 0 }));
  const exact = parts.map((p) => (Math.max(0, p.cents) / of) * 100), marks = exact.map((n) => (n > 0 ? Math.max(1, Math.floor(n)) : 0));
  const all = Math.min(100, Math.round((sum / of) * 100));
  const count = () => marks.reduce((n, m) => n + m, 0);
  // The largest remainders get what rounding down left over. Anything too many comes off the largest.
  const order = exact.map((n, i) => ({ i, rest: n - Math.floor(n) })).filter(({ i }) => exact[i] >= 1).sort((a, b) => b.rest - a.rest);
  for (let k = 0; count() < all && order.length; k++) marks[order[k % order.length].i]++;
  while (count() > all && Math.max(...marks) > 1) marks[marks.indexOf(Math.max(...marks))]--;
  return parts.map((p, i) => ({ ...p, marks: marks[i] }));
}

/** Where each part of a ring begins and how long it is, in hundredths of a turn. */
export function arcs(cents: number[], whole: number): { from: number; size: number }[] {
  const of = Math.max(whole, cents.reduce((n, c) => n + Math.max(0, c), 0));
  let from = 0;
  return cents.map((c) => {
    const size = of > 0 ? (Math.max(0, c) / of) * 100 : 0, arc = { from, size };
    from += size;
    return arc;
  });
}

/** The moment `day` begins where the person is. */
export function startOf(day: Day, timeZone: string): number {
  const wanted = Date.parse(`${day}T00:00:00Z`);
  const shows = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const ahead = (at: number) => { const p = Object.fromEntries(shows.formatToParts(at).map(({ type, value }) => [type, value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - at; };
  // The clock may change between the first guess and the answer, so look again from there.
  const guess = wanted - ahead(wanted);
  return wanted - ahead(guess);
}

const two = (n: number) => String(n).padStart(2, "0");
/** 13d 05h 51m 07s. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), days = Math.floor(s / 86400);
  return `${days ? `${days}d ` : ""}${two(Math.floor(s / 3600) % 24)}h ${two(Math.floor(s / 60) % 60)}m ${two(s % 60)}s`;
}

/** One word for the share of a month's pay that was kept. */
export const keptWord = (percent: number) => (percent >= 20 ? "Strong" : percent >= 10 ? "Good" : percent > 0 ? "A little" : percent === 0 ? "Nothing kept" : "Overspent");

/** The budget that has used most of its limit. */
export const tightest = <T extends { spentCents: number; limitCents: number }>(budgets: T[]): T | null =>
  budgets.filter((b) => b.limitCents > 0).sort((a, b) => b.spentCents / b.limitCents - a.spentCents / a.limitCents)[0] ?? null;

const written = /^(−|-)?([€£$₹]?)([\d,]+)(?:\.(\d+))?(%?)$/;
/** What to show part of the way from one written number to another. Two that can't be compared simply change over. */
export function counting(from: string, to: string, share: number): string {
  const a = from.match(written), b = to.match(written);
  if (share >= 1 || !a || !b || a[2] !== b[2] || a[5] !== b[5]) return to;
  const value = (m: RegExpMatchArray) => (m[1] ? -1 : 1) * Number(`${m[3].replaceAll(",", "")}.${m[4] ?? 0}`);
  const now = value(a) + (value(b) - value(a)) * Math.max(0, share), digits = b[4]?.length ?? 0;
  const text = new Intl.NumberFormat(b[2] === "₹" ? "en-IN" : "en-IE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(now));
  return `${now < 0 && /[1-9]/.test(text) ? "−" : ""}${b[2]}${text}${b[5]}`;
}
