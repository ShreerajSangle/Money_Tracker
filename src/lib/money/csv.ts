import type { Movement } from "./load";
import { transferOf } from "./plan";

/** Quotes text, and stops a spreadsheet from running a name that starts like a formula. */
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;

export function toCsv(rows: Movement[], budgetName: (id: string | null) => string, accountName: (id: string | null) => string, currency: string) {
  // A transfer names both accounts. Everything else names the one it changed.
  const accounts = (t: Movement) => {
    const { from, to } = t.kind === "savings" ? transferOf(t) : t.delta_cents < 0 ? { from: t.to_savings_id, to: undefined } : { from: undefined, to: t.to_savings_id };
    return [from, to].map((x) => (x === undefined ? "" : cell(accountName(x))));
  };
  const line = (t: Movement) => [t.occurred_on, cell(t.label), t.kind, cell(budgetName(t.category_id)), ((t.kind === "savings" ? Math.abs(t.delta_cents) : t.delta_cents) / 100).toFixed(2), ...accounts(t), t.total_cents === null ? "" : (t.total_cents / 100).toFixed(2), t.people ?? "",
    t.parts ? cell(t.parts.map((p) => `${budgetName(p.category_id) || "No budget"} ${(p.cents / 100).toFixed(2)}`).join(", ")) : ""].join(",");
  // The mark at the start tells Excel the file is UTF-8, so é and € survive.
  return "\uFEFF" + [`Date,Name,Type,Budget,Amount in ${currency},From account,To account,Whole shared cost,People sharing,Split between budgets`, ...rows.map(line)].join("\r\n") + "\r\n";
}
