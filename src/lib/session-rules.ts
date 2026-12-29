/** Decisions about sessions, kept free of any framework so they can be tested directly. */

/** How long a code keeps someone signed in. private.passed_mfa_since in the database holds the same limit. */
export const SESSION_DAYS = 30;
export const FRESH_CODE_SECONDS = 5 * 60;

export type Claims = { sub: string; email?: unknown; aal?: unknown; amr?: unknown };
export type Member = {
  user_id: string;
  display_name: string;
  role: "owner" | "member";
  status: "invited" | "active" | "removed";
  access_reset_at: string;
};
export type Step = "sign-in" | "no-access" | "set-up" | "verify" | "expired" | "ok";

function lastTime(claims: Claims, methods: string[]): number | null {
  if (!Array.isArray(claims.amr)) return null;
  const times = claims.amr
    .filter((e): e is { method: string; timestamp: number } =>
      typeof e === "object" && e !== null && methods.includes(e.method) && typeof e.timestamp === "number")
    .map((e) => e.timestamp);
  return times.length ? Math.max(...times) : null;
}

/** When an authenticator code was last entered, in seconds, or null. */
export const mfaAt = (claims: Claims) => (claims.aal === "aal2" ? lastTime(claims, ["totp", "mfa/totp"]) : null);

/** When this session was opened from an invite or reset link, in seconds, or null. */
export const linkOpenedAt = (claims: Claims) => lastTime(claims, ["otp", "invite", "recovery"]);

/** True once the last code is too old. Signing in then takes the password and a new code. */
export function codeExpired(claims: Claims, now = Date.now()) {
  const at = mfaAt(claims);
  return at !== null && now / 1000 - at > SESSION_DAYS * 86400;
}

/** What this person has to do next. The database enforces the same rules independently. */
export function nextStep(claims: Claims | null, member: Member | null): Step {
  if (!claims) return "sign-in";
  if (!member || member.status === "removed") return "no-access";
  const resetAt = Math.floor(Date.parse(member.access_reset_at) / 1000);
  // Joining has to start from a one-time link. A password alone is not enough.
  if (member.status === "invited") return (linkOpenedAt(claims) ?? 0) >= resetAt ? "set-up" : "no-access";
  const at = mfaAt(claims);
  if (at === null || at < resetAt) return "verify";
  return codeExpired(claims) ? "expired" : "ok";
}

export function hasFreshCode(claims: Claims, now = Date.now()) {
  const at = mfaAt(claims);
  return at !== null && now / 1000 - at <= FRESH_CODE_SECONDS;
}

/** The role and the one address set for this site. private.is_owner in the database checks both again. */
export function isOwner(claims: Claims | null, member: Member | null, ownerEmail: string | null) {
  return !!ownerEmail && member?.role === "owner" && typeof claims?.email === "string" && claims.email.toLowerCase() === ownerEmail;
}

const places = ["/", "/spending", "/budgets", "/bills", "/goals", "/debts", "/accounts", "/reports", "/account", "/account/delete", "/admin", "/start"];

/** Only ever returns one of our own pages, so a link cannot send someone elsewhere after login. */
export function safeNext(value: unknown) {
  return typeof value === "string" && places.includes(value) ? value : "/";
}
