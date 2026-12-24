import { totalsIn } from "./text";

export type Word = { text: string; sure: number; x0: number; y0: number; x1: number; y1: number };

const price = /^\D{0,4}\d[\d.,]*[.,]\d{2}\D{0,3}$/, notMoney = /^\d{1,2}:\d{2}|%|^\D*\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}\D*$/;

/** Puts words found anywhere on a picture back into the rows a person sees, so a price stays beside its name. */
export function rowsOf(words: Word[]): Word[][] {
  const rows: Word[][] = [], middle = (w: Word) => w.y0 + w.y1;
  // Logos and icons come out as stray marks that the reader itself isn't sure of.
  for (const w of words.filter((w) => /[\p{L}\p{N}]/u.test(w.text) && w.sure >= (w.text.length > 1 ? 30 : 60)).sort((a, b) => middle(a) - middle(b))) {
    // On the same row when they share enough height with every word there, and that spot is still free.
    const shared = (r: Word[]) => Math.min(...r.map((o) => (w.x0 < o.x1 - 4 && w.x1 > o.x0 + 4 ? 0 : (Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0)) / Math.min(o.y1 - o.y0, w.y1 - w.y0))));
    const row = rows.slice(-4).map((r) => ({ r, s: shared(r) })).filter((x) => x.s >= 0.4).sort((a, b) => b.s - a.s)[0];
    if (row) row.r.push(w); else rows.push([w]);
  }
  const top = (r: Word[]) => Math.min(...r.map((w) => w.y0));
  return rows.map((r) => r.sort((a, b) => a.x0 - b.x0)).sort((a, b) => top(a) - top(b));
}

export const textOfRows = (rows: Word[][]) => rows.map((r) => r.map((w, i) => (i ? (w.x0 - r[i - 1].x1 > 1.5 * (w.y1 - w.y0) ? "  " : " ") : "") + w.text).join("")).join("\n");

/** Whether every price was read for certain. A wrong price is worse than none, so one doubtful one is enough to say no. */
export function pricesSure(words: Word[], rows: Word[][]): boolean {
  const prices = words.filter((w) => price.test(w.text) && !notMoney.test(w.text));
  if (!prices.length || prices.some((w) => w.sure < 70)) return false;
  // Prices line up on the right. Anything else ending there, such as "89" for "1.89", is a price that was misread.
  const edges = prices.map((w) => w.x1), lined = (w: Word) => edges.some((x) => Math.abs(x - w.x1) <= (w.y1 - w.y0) / 2);
  if (words.some((w) => lined(w) && !prices.includes(w) && !notMoney.test(w.text) && (/^\D{0,3}\d[\d\s.,:]*\D{0,2}$/.test(w.text) || w.sure < 70))) return false;
  return !rows.some((r) => /^\W*total\b/i.test(textOfRows([r])) && !r.some((w) => prices.includes(w))) || totalsIn(textOfRows(rows)).size > 0;
}
