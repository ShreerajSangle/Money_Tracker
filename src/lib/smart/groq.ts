import "server-only";
import { env } from "@/lib/env";

/** The only file that talks to Groq. The model for text is the DEFAULT_MODELS setting. It can't see pictures, so photos have their own. */
const PHOTO_MODEL = "qwen/qwen3.8-27b";

/** Groq asked for a pause, usually because the free limit was reached. Nothing is wrong, so the work waits. */
export class Busy extends Error { constructor(readonly seconds: number) { super("Groq is busy"); } }
const pausedUntil = new Map<string, number>(); // each model has its own limit

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type Ask = { model: "photo" | "text"; system: string; user: string | Part[]; schema?: object };

/** One question, one answer. Nothing sent or received is ever logged. */
export async function askGroq({ model, system, user, schema }: Ask): Promise<string> {
  if (!env.groqKey) throw new Error("No Groq key");
  // Room for the answer counts towards the free limit, so ask for what this text could need and no more.
  const name = model === "photo" ? PHOTO_MODEL : env.groqModel, room = typeof user === "string" ? Math.min(6000, 1200 + user.length) : 3000;
  const wait = (pausedUntil.get(name) ?? 0) - Date.now();
  if (wait > 0) throw new Busy(Math.ceil(wait / 1000));
  const send = (temperature: number) => fetch(`${env.groqUrl}/chat/completions`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${env.groqKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: name, temperature, max_completion_tokens: room, messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(name.includes("gpt-oss") && { reasoning_effort: "low" }),
      ...(schema && { response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } }),
    }),
  });
  let reply = await send(0);
  // Its answer didn't fit the form. Asked the same way it would say the same, so allow a little variety, once.
  if (reply.status === 400 && schema && (await reply.clone().json().catch(() => null))?.error?.code === "json_validate_failed") reply = await send(0.4);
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
