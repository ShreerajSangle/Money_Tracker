/** How much is allowed, and whose try it was. Free of any framework so it can be tested directly. */

const MINUTES = 60, HOURS = 3600;
/** One number for each thing counted, in the order given to takeTurn(). */
export const rules = {
  password: { most: [5, 20], seconds: 15 * MINUTES }, // this email from this connection, then this connection
  code: { most: [5], seconds: 15 * MINUTES },         // this person
  link: { most: [10], seconds: 15 * MINUTES },        // this connection
  download: { most: [10], seconds: HOURS },           // this person
  file: { most: [40], seconds: 24 * HOURS },          // this person
  ai: { most: [100, 300], seconds: 24 * HOURS },      // this person, then the whole site
};
export type Limited = keyof typeof rules;

/** All the files one person may keep. */
export const MAX_STORED = 200 * 1024 * 1024;

/** The visitor's address. Vercel sets these headers itself, so a visitor can't make one up. */
export function connectionOf(headers: Pick<Headers, "get">): string {
  const address = (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim().toLowerCase();
  if (!address) return "unknown";
  if (!address.includes(":")) return address;
  if (address.includes(".")) return address.split(":").at(-1)!; // an older address written the newer way
  // One home gets billions of these addresses, and the first half is what they share.
  const [start, end] = address.split("::"), left = start.split(":").filter(Boolean), right = (end ?? "").split(":").filter(Boolean);
  return [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right].slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}

export function waitWords(seconds: number) {
  const minutes = Math.ceil(seconds / 60), hours = Math.ceil(minutes / 60);
  return minutes <= 1 ? "a minute" : minutes < 60 ? `${minutes} minutes` : hours === 1 ? "an hour" : `${hours} hours`;
}
