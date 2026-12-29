import "server-only";
import { randomUUID } from "node:crypto";
import { MAX_STORED } from "@/lib/limit-rules";
import { giveBack, refusal } from "@/lib/limits";
import { tooDetailed } from "@/lib/picture-size";
import type { userClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof userClient>>;
const MAX_BYTES = 4 * 1024 * 1024; // Vercel accepts requests up to 4.5 MB
export const receiptTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" } as const;

/** Goes by what the file contains, not by its name or what the browser says it is. */
export function typeOf(bytes: Uint8Array): keyof typeof receiptTypes | null {
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (text.startsWith("\xff\xd8\xff")) return "jpg";
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "webp";
  return text.startsWith("%PDF-") ? "pdf" : null;
}

/** Stores a file in the person's own folder. The path is null when no file was chosen. A goal's picture has to be a photo. */
export async function storeReceipt(db: Db, person: string, file: FormDataEntryValue | null, photoOnly = false): Promise<{ path: string | null; error?: string }> {
  if (!(file instanceof File) || file.size === 0) return { path: null };
  if (file.size > MAX_BYTES) return { path: null, error: "That file is over 4 MB. Try a smaller one." };
  const bytes = new Uint8Array(await file.arrayBuffer()), type = typeOf(bytes);
  if (!type) return { path: null, error: "Add a photo or a PDF. Other files can’t be kept here." };
  if (photoOnly && type === "pdf") return { path: null, error: "Add a photo, not a PDF." };
  if (type !== "pdf" && tooDetailed(bytes, type)) return { path: null, error: "That picture is too large to open safely. Try a smaller one." };
  const { data: kept, error: unknown } = await db.rpc("stored_bytes");
  if (unknown) return { path: null, error: "The file wasn’t saved. Try again in a moment." };
  if (Number(kept) + bytes.length > MAX_STORED) return { path: null, error: "Your files take up 200 MB, the most there’s room for. Delete a few receipts first." };
  const refused = await refusal("file", person);
  if (refused) return { path: null, error: refused };
  const path = `${person}/${randomUUID()}.${type}`;
  const { error } = await db.storage.from("receipts").upload(path, bytes, { contentType: receiptTypes[type] });
  if (error) await giveBack("file", person);
  return error ? { path: null, error: "The file wasn’t saved. Try again in a moment." } : { path };
}

/** The record matters more than the file, so a file that won't delete is only logged. */
export async function deleteReceipts(db: Db, paths: string[]) {
  if (!paths.length) return;
  const { error } = await db.storage.from("receipts").remove(paths);
  if (error) console.error("A receipt could not be deleted");
}
export const deleteReceipt = (db: Db, path: string | null | undefined) => deleteReceipts(db, path ? [path] : []);

/** Every file in someone's own folder, for when they leave. Throws if any might be left, because nobody could reach it afterwards. */
export async function deleteAllReceipts(db: Db, person: string) {
  const folder = db.storage.from("receipts");
  for (;;) {
    const { data, error } = await folder.list(person, { limit: 1000 });
    if (error) throw new Error("Could not list the files");
    if (!data.length) return;
    const removed = await folder.remove(data.map((f) => `${person}/${f.name}`));
    if (removed.error || !removed.data.length) throw new Error("Could not delete the files");
  }
}
