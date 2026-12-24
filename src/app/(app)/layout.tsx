import { cookies } from "next/headers";
import { IdleLock } from "@/components/idle-lock";
import { Menu } from "@/components/menu";
import type { Choice } from "@/components/money-fields";
import { getAccess } from "@/lib/access";
import { todayIn } from "@/lib/money/dates";

/** What the phone's Add button needs. Null until setup is done. */
async function addDetails() {
  const { db, step } = await getAccess();
  if (step !== "ok") return null;
  const [opening, categories] = await Promise.all([
    db.from("transactions").select("occurred_on").eq("kind", "opening").maybeSingle(),
    db.from("categories").select("id, name, icon, color").order("position").order("created_at"),
  ]);
  if (!opening.data) return null;
  return { choices: (categories.data ?? []) as Choice[], today: todayIn("Europe/Dublin"), since: opening.data.occurred_on as string };
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Pages do their own access checks. This only decides what the menu shows.
  const [{ member }, add, jar] = await Promise.all([getAccess(), addDetails(), cookies()]);
  return (
    <>
      <IdleLock />
      <Menu owner={member?.role === "owner"} dark={jar.get("theme")?.value === "dark"} add={add} />
      <main className="mx-auto max-w-[95rem] px-4 pb-36 pt-7 md:pb-10 md:pl-40 md:pr-6">{children}</main>
    </>
  );
}
