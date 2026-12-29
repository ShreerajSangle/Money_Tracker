import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { env } from "@/lib/env";
import { connectionOf, rules, waitWords, type Limited } from "@/lib/limit-rules";
import { countTry, uncountTry } from "@/lib/supabase/admin";

/** Nobody can turn this back into an email or address without the secret key. */
const scramble = (kind: Limited, who: string, place: number) => createHmac("sha256", env.secretKey).update(`${kind}:${place}:${who.toLowerCase()}`).digest("hex");
const keysOf = (kind: Limited, who: string[]) => who.map((w, i) => scramble(kind, w, i));

/** The connection this request came from. */
export const connection = async () => connectionOf(await headers());

/** Counts one try. 0 means go ahead, otherwise it's how many seconds to wait. */
export const takeTurn = (kind: Limited, ...who: string[]) => countTry(kind, keysOf(kind, who), rules[kind].most, rules[kind].seconds);

/** For a try that wasn't a wrong guess after all. Not worth stopping anyone for if it fails. */
export async function giveBack(kind: Limited, ...who: string[]) {
  await uncountTry(kind, keysOf(kind, who)).catch(() => console.error("A try could not be given back"));
}

const refusals: Record<Limited, (wait: string) => string> = {
  password: (wait) => `Too many attempts. Try again in ${wait}.`,
  code: (wait) => `Too many attempts. Try again in ${wait}.`,
  link: (wait) => `Too many attempts. Try again in ${wait}.`,
  download: (wait) => `That’s a lot of downloads. Try again in ${wait}.`,
  file: (wait) => `That’s 40 files in a day, the most there’s room for. Add more in ${wait}.`,
  ai: (wait) => `The daily limit for reading is used up. Try again in ${wait}.`,
};

/** Counts one try and says why not, or null to go ahead. When it can't be counted the answer is no, so a fault never opens the door. */
export async function refusal(kind: Limited, ...who: string[]): Promise<string | null> {
  try {
    const wait = await takeTurn(kind, ...who);
    return wait > 0 ? refusals[kind](waitWords(wait)) : null;
  } catch {
    console.error("A try could not be counted:", kind);
    return "That couldn’t be checked just now. Try again in a moment.";
  }
}
