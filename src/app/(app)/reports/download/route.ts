import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { toCsv } from "@/lib/money/csv";
import { allRows, movementColumns, type Movement } from "@/lib/money/load";
import { refusal } from "@/lib/limits";
import { hasFreshCode } from "@/lib/session-rules";

/** Everything the signed-in person has recorded. Needs a code entered in the last few minutes. */
export async function GET() {
  const { db, claims } = await requireMember("/reports");
  if (!hasFreshCode(claims)) redirect("/verify?next=%2Freports");
  const refused = await refusal("download", claims.sub);
  if (refused) return new Response(refused, { status: 429, headers: { "cache-control": "private, no-store" } });
  const [rows, categories, savings, settings] = await Promise.all([
    allRows<Movement>((a, b) => db.from("transactions").select(movementColumns).order("occurred_on").order("created_at").order("id").range(a, b)),
    allRows<{ id: string; name: string }>((a, b) => db.from("categories").select("id, name").order("id").range(a, b)),
    allRows<{ id: string; name: string }>((a, b) => db.from("savings").select("id, name").order("id").range(a, b)),
    db.from("settings").select("currency").maybeSingle(),
  ]);
  if (settings.error) throw new Error("Could not load your records");
  // Recorded before the file leaves. Without the record, no download.
  const { error } = await db.rpc("log_activity", { activity: "downloaded" });
  if (error) throw new Error("Could not record the download");
  const names = new Map([...categories, ...savings].map((c) => [c.id, c.name]));
  return new Response(toCsv(rows, (id) => names.get(id ?? "") ?? "", (id) => (id ? names.get(id) ?? "" : "Main account"), settings.data?.currency ?? "EUR"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="money.csv"' },
  });
}
