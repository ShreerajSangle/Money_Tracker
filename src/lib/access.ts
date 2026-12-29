import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { env } from "@/lib/env";
import { hasFreshCode, isOwner, nextStep, type Claims, type Member } from "@/lib/session-rules";
import { userClient } from "@/lib/supabase/server";

/** Reads and verifies the session once per request. */
export const getAccess = cache(async () => {
  const db = await userClient();
  const { data } = await db.auth.getClaims();
  const claims = (data?.claims ?? null) as Claims | null;
  let member: Member | null = null;
  if (claims) {
    const { data: row, error } = await db.from("members")
      .select("user_id, display_name, role, status, access_reset_at")
      .eq("user_id", claims.sub).maybeSingle();
    if (error) throw new Error("Could not check access");
    member = row as Member | null;
  }
  return { db, claims, member, step: nextStep(claims, member), owner: isOwner(claims, member, env.ownerEmail) };
});

/** Call at the top of every private page and action. Hiding a link is not protection. */
export async function requireMember(from = "/") {
  const { db, claims, member, step, owner } = await getAccess();
  if (step === "sign-in" || step === "expired") redirect("/sign-in");
  if (step === "no-access") redirect("/no-access");
  if (step === "set-up") redirect("/set-up");
  if (step === "verify") redirect(`/verify?next=${encodeURIComponent(from)}`);
  return { db, claims: claims!, member: member!, owner };
}

/** The owner, by role and by email address, with an authenticator code entered in the last few minutes. To anyone else there is no such page. */
export async function requireOwner() {
  const access = await requireMember("/admin");
  if (!access.owner) notFound();
  if (!hasFreshCode(access.claims)) redirect("/verify?next=%2Fadmin");
  return access;
}
