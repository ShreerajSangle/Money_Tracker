import { requireMember } from "@/lib/access";
import { markOf, uploadColumns, type Upload } from "@/lib/smart/review";

/** Whether anything has moved on while files are read, so the page is only redrawn when there is something new. */
export async function GET() {
  const { db } = await requireMember("/spending");
  const [uploads, asking] = await Promise.all([
    db.from("uploads").select(uploadColumns).neq("status", "read").order("created_at").order("id").range(0, 999),
    db.from("drafts").select("id").eq("status", "pending").eq("asking", true).order("id").range(0, 999),
  ]);
  if (uploads.error || asking.error) return new Response(null, { status: 503 });
  return Response.json({ mark: markOf(uploads.data as Upload[], asking.data.length) }, { headers: { "cache-control": "private, no-store" } });
}
