import { requireMember } from "@/lib/access";
import { receiptTypes } from "@/lib/receipts";

const missing = () => new Response("Not found", { status: 404 });

/** One receipt, or a photo still waiting for review, for the person it belongs to. The database and the file store each check that again. */
export async function GET(_: Request, { params }: RouteContext<"/receipts/[id]">) {
  const { db } = await requireMember("/spending");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return missing();
  const { data: row } = await db.from("transactions").select("receipt_path").eq("id", id).maybeSingle();
  const path = (row?.receipt_path ?? (await db.from("uploads").select("path").eq("id", id).maybeSingle()).data?.path) as string | null | undefined;
  if (!path) return missing();
  const { data } = await db.storage.from("receipts").download(path);
  const type = path.split(".").at(-1) as keyof typeof receiptTypes;
  if (!data || !(type in receiptTypes)) return missing();
  return new Response(data, {
    headers: { "content-type": receiptTypes[type], "content-disposition": `${type === "pdf" ? "attachment" : "inline"}; filename="receipt.${type}"`, "cache-control": "private, no-store" },
  });
}
