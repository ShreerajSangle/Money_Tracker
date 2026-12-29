import "server-only";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * DANGER: this connection bypasses every privacy rule in the database.
 * Everything it is allowed to do is listed in this file. Keep the client private,
 * never add a money table here, and call these only after requireOwner(),
 * except the last four: two act on the person asking, and two count tries before anyone has signed in.
 */
function client() {
  return createClient(env.supabaseUrl, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

// The token sits after "#", which browsers never send to a server, so it stays out of logs.
const link = (type: "invite" | "recovery", token: string) => `${env.siteUrl}/welcome#${type}.${token}`;

export async function createInvite(email: string, displayName: string) {
  const db = client();
  const { data, error } = await db.auth.admin.generateLink({ type: "invite", email });
  check(error);
  const userId = data.user!.id;
  const added = await db.from("members").insert({ user_id: userId, display_name: displayName });
  if (added.error) {
    await db.auth.admin.deleteUser(userId);
    check(added.error);
  }
  await db.from("activity_log").insert({ user_id: userId, kind: "invited" });
  return link("invite", data.properties!.hashed_token);
}

/** Closes the database first, so access ends even if a later step fails. */
export async function removeAccess(userId: string) {
  const db = client();
  check((await db.from("members").update({ status: "removed" }).eq("user_id", userId).eq("role", "member")).error);
  await db.from("activity_log").insert({ user_id: userId, kind: "removed" });
  check((await db.auth.admin.updateUserById(userId, { ban_duration: "876000h" })).error);
}

/** Clears someone's authenticators and returns a one-time link to set up again. */
export async function resetAccess(userId: string) {
  const db = client();
  const reset = { status: "invited", access_reset_at: new Date().toISOString() };
  const updated = await db.from("members").update(reset).eq("user_id", userId).eq("role", "member").select("user_id");
  check(updated.error);
  if (!updated.data?.length) throw new Error("No such member");
  await db.from("activity_log").insert({ user_id: userId, kind: "access_reset" });

  const { data: factors, error: listError } = await db.auth.admin.mfa.listFactors({ userId });
  check(listError);
  for (const factor of factors?.factors ?? []) {
    check((await db.auth.admin.mfa.deleteFactor({ id: factor.id, userId })).error);
  }
  // The old password stops working too, in case it was stolen.
  const password = randomBytes(36).toString("base64url");
  check((await db.auth.admin.updateUserById(userId, { ban_duration: "none", password })).error);
  const { data: found, error: userError } = await db.auth.admin.getUserById(userId);
  check(userError);
  const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email: found.user!.email! });
  check(error);
  return link("recovery", data.properties!.hashed_token);
}

/** Whether anyone but the owner can still get in, or is about to. */
export async function othersHaveAccess() {
  const { count, error } = await client().from("members").select("user_id", { count: "exact", head: true }).eq("role", "member").neq("status", "removed");
  check(error);
  return (count ?? 0) > 0;
}

/** Deletes a sign-in. The database deletes everything that belongs to it in the same step. Only ever call it with the signed-in person's own id. */
export async function deleteAccount(userId: string) {
  check((await client().auth.admin.deleteUser(userId)).error);
}

/** Only through src/lib/limits.ts, which scrambles who it was. */
export async function countTry(what: string, keys: string[], most: number[], seconds: number) {
  const { data, error } = await client().rpc("take_turn", { what, keys, most, seconds });
  check(error);
  return Number(data);
}

export async function uncountTry(what: string, keys: string[]) {
  check((await client().rpc("give_back", { what, keys })).error);
}
