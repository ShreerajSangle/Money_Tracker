"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccess, requireMember } from "@/lib/access";
import { hasLeaked } from "@/lib/leaked";
import { connection, giveBack, refusal } from "@/lib/limits";
import { deleteAllReceipts } from "@/lib/receipts";
import { hasFreshCode, mfaAt, safeNext } from "@/lib/session-rules";
import { deleteAccount, othersHaveAccess } from "@/lib/supabase/admin";
import { userClient } from "@/lib/supabase/server";

export type FormState = { error?: string; setup?: { factorId: string; qr: string; secret: string } };

const codeRule = z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/));
const tooMany = "Too many attempts. Wait a minute, then try again.";
/** Counted before the answer is known, so many guesses at once can't slip past. Only a wrong one stays counted. */
const wrong = (error: { status?: number } | null) => !!error?.status && error.status >= 400 && error.status < 500 && error.status !== 429;

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const input = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  if (!input.success) return { error: "Enter your email and password." };
  const who = [`${input.data.email.toLowerCase()} ${await connection()}`, await connection()], refused = await refusal("password", ...who);
  if (refused) return { error: refused };
  const { error } = await (await userClient()).auth.signInWithPassword(input.data);
  if (!wrong(error)) await giveBack("password", ...who);
  // The same message for every cause, so nobody can find out who has an account.
  if (error) return { error: error.status === 429 ? tooMany : "That email and password don’t match." };
  redirect("/verify");
}

/**
 * Lets someone in with a one-time link. A link the owner passed on is used up here, on a button press, so message previews can't spend it.
 * A link Supabase emailed was used up when it was opened, and brings a session that still has no code.
 */
export async function openInvite(_: FormState, form: FormData): Promise<FormState> {
  const input = z.union([
    z.object({ type: z.enum(["invite", "recovery"]), token: z.string().regex(/^[\w-]{20,200}$/) }),
    z.object({ access: z.string().max(4000).regex(/^[\w-]+\.[\w-]+\.[\w-]+$/), refresh: z.string().regex(/^[\w-]{8,200}$/) }),
  ]).safeParse(Object.fromEntries(form));
  const expired = { error: "This link has expired or was already used. Ask for a new one." };
  if (!input.success) return expired;
  const from = await connection(), refused = await refusal("link", from);
  if (refused) return { error: refused };
  const db = await userClient();
  const { data, error } = "token" in input.data
    ? await db.auth.verifyOtp({ type: input.data.type, token_hash: input.data.token })
    : await db.auth.setSession({ access_token: input.data.access, refresh_token: input.data.refresh });
  if (!wrong(error)) await giveBack("link", from);
  if (error) return expired;
  if ("access" in input.data) {
    // Only for joining. Anyone who already has a password still needs it.
    const { data: member } = await db.from("members").select("status").eq("user_id", data.user!.id).maybeSingle();
    if (member?.status !== "invited") {
      await db.auth.signOut({ scope: "local" });
      return expired;
    }
  }
  redirect("/set-up");
}

async function requireJoining() {
  const { db, step } = await getAccess();
  if (step === "sign-in" || step === "expired") redirect("/sign-in");
  if (step === "no-access") redirect("/no-access");
  if (step !== "set-up") redirect("/");
  return db;
}

export async function choosePassword(_: FormState, form: FormData): Promise<FormState> {
  const db = await requireJoining();
  const password = form.get("password");
  if (typeof password !== "string" || password.length < 14) return { error: "Use at least 14 characters. A few random words work well." };
  if (new TextEncoder().encode(password).length > 72) return { error: "That is too long. Use 72 characters or fewer." };
  if (password !== form.get("again")) return { error: "The two passwords don’t match." };
  if (await hasLeaked(password)) return { error: "That password has been in a known leak, so it’s easy to guess. Choose another." };
  const { error } = await db.auth.updateUser({ password });
  if (error && error.code !== "same_password") return { error: "That password wasn’t accepted. Try a less common one." };
  redirect("/set-up/authenticator");
}

/** Starts adding an authenticator: during joining, or later from Account. */
export async function startAuthenticator(): Promise<FormState> {
  const access = await getAccess();
  if (access.step !== "set-up") {
    const { claims } = await requireMember("/account");
    if (!hasFreshCode(claims)) redirect("/verify?next=%2Faccount");
  }
  const { data: existing } = await access.db.auth.mfa.listFactors();
  for (const factor of existing?.all ?? []) {
    if (factor.status === "unverified") await access.db.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await access.db.auth.mfa.enroll({
    factorType: "totp", issuer: "Money tracker", friendlyName: `Authenticator ${new Date().toISOString()}`,
  });
  if (error) return { error: "Couldn’t start. Try again in a moment." };
  return { setup: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

export async function confirmAuthenticator(state: FormState, form: FormData): Promise<FormState> {
  const access = await getAccess();
  const joining = access.step === "set-up";
  if (!joining) await requireMember("/account");
  const code = codeRule.safeParse(form.get("code"));
  const factorId = z.uuid().safeParse(form.get("factorId"));
  if (!code.success || !factorId.success) return { ...state, error: "Enter the 6 digits from your app." };
  const person = access.claims!.sub, refused = await refusal("code", person);
  if (refused) return { ...state, error: refused };
  const { error } = await access.db.auth.mfa.challengeAndVerify({ factorId: factorId.data, code: code.data });
  if (!wrong(error)) await giveBack("code", person);
  if (error) return { ...state, error: error.status === 429 ? tooMany : "That code didn’t work. Try the newest one." };
  if (joining) {
    const { error: joinError } = await access.db.rpc("finish_joining");
    if (joinError) return { ...state, error: "Couldn’t finish joining. Ask for a new link." };
  }
  redirect(joining ? "/account?welcome=1" : "/account");
}

export async function verifyCode(_: FormState, form: FormData): Promise<FormState> {
  const { db, claims, member } = await getAccess();
  if (!claims) redirect("/sign-in");
  if (!member || member.status === "removed") redirect("/no-access");
  if (member.status === "invited") redirect("/set-up");
  const code = codeRule.safeParse(form.get("code"));
  if (!code.success) return { error: "Enter the 6 digits from your app." };
  const { data: factors } = await db.auth.mfa.listFactors();
  const verified = factors?.totp ?? [];
  const chosen = verified.find((f) => f.id === form.get("factorId")) ?? verified[0];
  if (!chosen) return { error: "No authenticator is set up. Ask for a reset link." };
  const firstTime = mfaAt(claims) === null;
  const refused = await refusal("code", claims.sub);
  if (refused) return { error: refused };
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId: chosen.id, code: code.data });
  if (!wrong(error)) await giveBack("code", claims.sub);
  if (error) return { error: error.status === 429 ? tooMany : "That code didn’t work. Try the newest one." };
  if (firstTime) await db.rpc("log_activity", { activity: "signed_in" });
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  await (await userClient()).auth.signOut({ scope: "local" });
  redirect("/sign-in");
}

export async function signOutEverywhere() {
  const { db } = await requireMember("/account");
  const { error } = await db.rpc("end_all_sessions");
  if (error) throw new Error("Could not end sessions");
  await db.auth.signOut({ scope: "global" });
  redirect("/sign-in");
}

/** For good. Files first, because nobody could open that folder once its owner is gone. */
export async function deleteMyAccount(_: FormState, form: FormData): Promise<FormState> {
  const { db, claims, member } = await requireMember("/account/delete");
  if (!hasFreshCode(claims)) redirect("/verify?next=%2Faccount%2Fdelete");
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== "delete") return { error: "Type the word delete to confirm. Nothing was changed." };
  try {
    if (member.role === "owner" && (await othersHaveAccess())) return { error: "Other people still use this site. Remove their access in Admin first." };
  } catch {
    return { error: "Couldn’t check who else uses this site. Nothing was changed." };
  }
  try {
    await deleteAllReceipts(db, member.user_id);
    await deleteAccount(member.user_id);
  } catch {
    return { error: "Couldn’t finish. Some of your receipts may already be gone, your records are not. Try again." };
  }
  await db.auth.signOut({ scope: "local" });
  redirect("/delete-data?done=1");
}
