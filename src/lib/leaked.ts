import "server-only";
import { createHash } from "node:crypto";

/**
 * Whether a password is in known leaks. Have I Been Pwned gets the first five characters of a scrambled form,
 * which thousands of passwords share, and answers with all of them. The password itself never leaves here.
 */
export async function hasLeaked(password: string): Promise<boolean> {
  const scrambled = createHash("sha1").update(password).digest("hex").toUpperCase(), rest = scrambled.slice(5);
  const site = (process.env.LEAKED_PASSWORDS_URL || "https://api.pwnedpasswords.com").replace(/\/$/, "");
  try {
    const reply = await fetch(`${site}/range/${scrambled.slice(0, 5)}`, { cache: "no-store", headers: { "add-padding": "true" }, signal: AbortSignal.timeout(3000) });
    if (!reply.ok) throw new Error("no answer");
    // Made-up rows are mixed in with a count of 0, to hide how long the real answer is.
    return (await reply.text()).split("\n").some((line) => { const [end, times] = line.trim().split(":"); return end === rest && Number(times) > 0; });
  } catch {
    console.error("Leaked passwords could not be checked"); // the 14 characters and the code still protect them
    return false;
  }
}
