/** The same limit as in the database. */
export const MAX_CENTS = 10_000_000_000;

/** Reads "4.50", "4,50", "€1,200", "1.200,50", "₹1,20,000" or "12" as whole cents. Null when it isn't an amount. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[€£$₹\s]/g, "");
  if (!/^\d[\d.,]*$/.test(t)) return null;
  // A final dot or comma with one or two digits after it marks the cents.
  const [, whole, cents = ""] = t.match(/^(.*?)(?:[.,](\d{1,2}))?$/)!;
  if (!/^(\d+|\d{1,3}([.,]\d{2,3})*[.,]\d{3})$/.test(whole)) return null;
  const value = Number(whole.replace(/[.,]/g, "")) * 100 + Number(cents.padEnd(2, "0"));
  return value <= MAX_CENTS ? value : null;
}

/** A balance may be overdrawn, so a minus sign is allowed here and nowhere else. */
export function parseBalance(text: string): number | null {
  const t = text.trim().replace("−", "-"), cents = parseAmount(t.replace(/^([€£$₹]?)-/, "$1"));
  return cents === null ? null : t.includes("-") ? -cents : cents;
}

/** Splits "coffee 4.50" into a name and an amount. A number with a currency sign wins, otherwise the last one. */
export function parseQuickAdd(text: string): { label: string; cents: number } | null {
  const found = [...text.matchAll(/(?<![\p{L}\d.,])([€£$₹]\s?)?(\d[\d.,]*\d|\d)(\s?[€£$₹])?(?![\p{L}\d])/gu)];
  const pick = found.findLast((m) => m[1] || m[3]) ?? found.at(-1);
  if (!pick) return null;
  const cents = parseAmount(pick[2]);
  const label = (text.slice(0, pick.index) + " " + text.slice(pick.index + pick[0].length)).replace(/\s+/g, " ").replace(/^[\s.,:–-]+|[\s.,:–-]+$/g, "");
  if (!cents || !label || label.length > 120) return null;
  return { label: label[0].toUpperCase() + label.slice(1), cents };
}
