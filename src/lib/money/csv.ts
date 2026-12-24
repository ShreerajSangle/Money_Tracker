import type { Movement } from "./load";

/** Quotes text, and stops a spreadsheet from running a name that starts like a formula. */
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;

export function toCsv(rows: Movement[], budgetName: (id: string | null) => string) {
  const line = (t: Movement) => [t.occurred_on, cell(t.label), t.kind, cell(budgetName(t.category_id)), (t.delta_cents / 100).toFixed(2), t.total_cents === null ? "" : (t.total_cents / 100).toFixed(2), t.people ?? ""].join(",");
  // The mark at the start tells Excel the file is UTF-8, so é and € survive.
  return "\uFEFF" + ["Date,Name,Type,Budget,Amount in euro,Whole shared cost,Split between", ...rows.map(line)].join("\r\n") + "\r\n";
}
