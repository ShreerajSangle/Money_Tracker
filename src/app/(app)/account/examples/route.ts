import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { categoryName } from "@/lib/smart/entry";
import { reviewedBy } from "@/lib/smart/suggest";
import { refusal } from "@/lib/limits";
import { hasFreshCode } from "@/lib/session-rules";

/** The signed-in person's own reviewed entries, one per line: what was read, what was suggested, and what they confirmed. */
export async function GET() {
  const { db, claims } = await requireMember("/account");
  if (!hasFreshCode(claims)) redirect("/verify?next=%2Faccount");
  const refused = await refusal("download", claims.sub);
  if (refused) return new Response(refused, { status: 429, headers: { "cache-control": "private, no-store" } });
  const [reviewed, budgets] = await Promise.all([reviewedBy(db), db.from("categories").select("id, name")]);
  if (budgets.error) throw new Error("Could not load your records");
  const { error } = await db.rpc("log_activity", { activity: "downloaded" });
  if (error) throw new Error("Could not record the download");
  const answer = (a: { kind: string | null; category: string | null } | undefined | null) => a && { kind: a.kind, category: categoryName(a.category, budgets.data) };
  const lines = reviewed.filter((d) => d.guess && d.source !== "typed").reverse().map((d) => JSON.stringify({
    source: d.source, name: d.seen.label, date: d.seen.day, direction: d.seen.out === null ? null : d.seen.out ? "out" : "in", amount: d.seen.cents === null ? null : d.seen.cents / 100, currency: d.seen.currency, items: d.seen.items.map((i) => i.name),
    baseline: answer(d.guess!.base), suggested: { ...answer(d.guess), by: d.guess!.by },
    confirmed: { ...answer(d.entry), ...(d.entry.parts && { split: d.entry.parts.map((p) => ({ category: categoryName(p.category, budgets.data), amount: p.cents / 100 })) }) }, warnings_dismissed: d.dismissed,
  }));
  return new Response(lines.join("\n") + (lines.length ? "\n" : ""), { headers: { "content-type": "application/x-ndjson; charset=utf-8", "content-disposition": 'attachment; filename="reviewed-entries.jsonl"', "cache-control": "private, no-store" } });
}
