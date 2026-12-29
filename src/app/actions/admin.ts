"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/access";
import { createInvite, removeAccess, resetAccess } from "@/lib/supabase/admin";

/** `sent` is the address a link was emailed to. `link` is only there when it wasn't, so it can be passed on by hand, and `limited` says the hourly limit was why. */
export type AdminState = { error?: string; link?: string; limited?: boolean; sent?: string };

export async function invite(_: AdminState, form: FormData): Promise<AdminState> {
  await requireOwner();
  const input = z.object({ name: z.string().trim().min(1).max(60), email: z.email().max(254) })
    .safeParse({ name: form.get("name"), email: form.get("email") });
  if (!input.success) return { error: "Enter a name and a valid email." };
  let made: Awaited<ReturnType<typeof createInvite>>;
  try {
    made = await createInvite(input.data.email, input.data.name);
  } catch {
    return { error: "Couldn’t create the invite. They may already have one: use Reset access instead." };
  }
  revalidatePath("/admin");
  return made.link ? made : { sent: input.data.email };
}

export async function remove(_: AdminState, form: FormData): Promise<AdminState> {
  const { member } = await requireOwner();
  const id = z.uuid().safeParse(form.get("userId"));
  if (!id.success || id.data === member.user_id) return { error: "That person can’t be removed." };
  try {
    await removeAccess(id.data);
  } catch {
    return { error: "Something went wrong. Check their status below before relying on this." };
  }
  revalidatePath("/admin");
  return {};
}

export async function reset(_: AdminState, form: FormData): Promise<AdminState> {
  const { member } = await requireOwner();
  const id = z.uuid().safeParse(form.get("userId"));
  if (!id.success || id.data === member.user_id) return { error: "Use the recovery script for your own account." };
  let made: Awaited<ReturnType<typeof resetAccess>>;
  try {
    made = await resetAccess(id.data);
  } catch {
    return { error: "Couldn’t finish the reset. They stay locked out until it succeeds, so try again." };
  }
  revalidatePath("/admin");
  return made.link ? { link: made.link, limited: made.limited } : { sent: made.email };
}
