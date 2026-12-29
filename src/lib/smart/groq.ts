import "server-only";
import { env } from "@/lib/env";
import { takeTurn } from "@/lib/limits";

/** The only file that talks to Groq. The models for text are the DEFAULT_MODELS setting. They can't see pictures, so a photo the app can't read itself has its own. */
const PHOTO_MODEL = "qwen/qwen3.8-27b";

/** Groq asked for a pause, usually because the free limit was reached. Nothing is wrong, so the work waits. */
export class Busy extends Error { constructor(readonly seconds: number) { super("Groq is busy"); } }
const pausedUntil = new Map<string, number>(); // each model has its own limit, and so does each person
/** How long this person still has to wait, so nothing is opened and read only to be turned away. The count in the database is what decides. */
export const pausedFor = (person: string) => Math.max(0, Math.ceil(((pausedUntil.get(person) ?? 0) - Date.now()) / 1000));

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type Ask = { person: string; model: "photo" | "text"; system: string; user: string | Part[]; schema?: object };

/** One question, one answer. The next model is asked only when the one before is at its limit or fails. Nothing sent or received is ever logged. */
export async function askGroq(ask: Ask): Promise<string> {
  if (!env.groqKey) throw new Error("No Groq key");
  let failed: unknown;
  for (const name of ask.model === "photo" ? [PHOTO_MODEL] : env.groqModels) {
    // Being told how long to wait is worth more than any other reason, and the shortest wait wins.
    try { return await askOne(name, ask); } catch (e) { if (!(failed instanceof Busy) || (e instanceof Busy && e.seconds < failed.seconds)) failed = e; }
  }
  throw failed;
}

async function askOne(name: string, { person, system, user, schema }: Ask): Promise<string> {
  // Room for the answer counts towards the free limit, so ask for what this text could need and no more.
  const room = typeof user === "string" ? Math.min(6000, 1500 + 2 * user.length) : 3000, wait = Math.max(pausedUntil.get(name) ?? 0, pausedUntil.get(person) ?? 0) - Date.now();
  if (wait > 0) throw new Busy(Math.ceil(wait / 1000));
  // Every request counts towards the day's cap, for this person and for the whole site.
  const over = await takeTurn("ai", person, "everyone");
  if (over > 0) { pausedUntil.set(person, Date.now() + over * 1000); throw new Busy(over); }
  const reply = await fetch(`${env.groqUrl}/chat/completions`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${env.groqKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: name, temperature: 0, max_completion_tokens: room, messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(name.includes("gpt-oss") && { reasoning_effort: "low" }),
      ...(schema && { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } }),
    }),
  });
  if (reply.status === 429 || reply.status === 503) {
    const seconds = Math.min(3600, Math.max(5, Math.ceil(Number(reply.headers.get("retry-after")) || 30)));
    pausedUntil.set(name, Date.now() + seconds * 1000);
    throw new Busy(seconds);
  }
  if (!reply.ok) throw new Error(`Groq answered ${reply.status}`);
  const body = await reply.json() as { choices?: { message?: { content?: unknown }; finish_reason?: string }[] }, choice = body.choices?.[0];
  if (typeof choice?.message?.content !== "string" || choice.finish_reason === "length") throw new Error("Groq gave no full answer");
  return choice.message.content;
}
