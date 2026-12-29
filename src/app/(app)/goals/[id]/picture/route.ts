import { requireMember } from "@/lib/access";
import { receiptTypes } from "@/lib/receipts";

const missing = () => new Response("Not found", { status: 404 });

/** A goal's photo, for the person it belongs to. The database and the file store each check that again. */
export async function GET(_: Request, { params }: RouteContext<"/goals/[id]/picture">) {
  const { db } = await requireMember("/goals");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return missing();
  const { data: goal } = await db.from("goals").select("picture_path").eq("id", id).maybeSingle();
  const path = goal?.picture_path as string | null | undefined;
  if (!path) return missing();
  const { data } = await db.storage.from("receipts").download(path), type = path.split(".").at(-1) as keyof typeof receiptTypes;
  if (!data || type === "pdf" || !(type in receiptTypes)) return missing();
  return new Response(data, { headers: { "content-type": receiptTypes[type], "content-disposition": "inline", "cache-control": "private, no-store" } });
}
