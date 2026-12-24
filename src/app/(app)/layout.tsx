import { cookies } from "next/headers";
import { IdleLock } from "@/components/idle-lock";
import { CurrencyProvider } from "@/components/currency";
import { Menu } from "@/components/menu";
import type { Account, Choice } from "@/components/money-fields";
import { getAccess } from "@/lib/access";
import { todayIn } from "@/lib/money/dates";
import type { Currency } from "@/lib/money/format";
import { photosFor } from "@/lib/smart/suggest";

/** What the phone's Add button needs. Null until setup is done. */
async function addDetails() {
  const { db, step } = await getAccess();
  if (step !== "ok") return null;
  const [settings, opening, categories, savings, shared] = await Promise.all([
    db.from("settings").select("time_zone, currency, smart_since").maybeSingle(),
    db.from("transactions").select("occurred_on").eq("kind", "opening").maybeSingle(),
    db.from("categories").select("id, name, icon, color").order("position").order("created_at"),
    db.from("savings").select("id, name").order("created_at"),
    db.from("transactions").select("people").gte("people", 2).order("occurred_on", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!settings.data || !opening.data) return null;
  return {
    choices: (categories.data ?? []) as Choice[], savings: (savings.data ?? []) as Account[], lastPeople: (shared.data?.people ?? null) as number | null,
    today: todayIn(settings.data.time_zone), since: opening.data.occurred_on as string, currency: settings.data.currency as Currency, photos: photosFor(settings.data.smart_since),
  };
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Pages do their own access checks. This only decides what the menu shows.
  const [{ member }, add, jar] = await Promise.all([getAccess(), addDetails(), cookies()]);
  return (
    <CurrencyProvider currency={add?.currency ?? "EUR"}>
      <IdleLock />
      <Menu owner={member?.role === "owner"} dark={jar.get("theme")?.value === "dark"} add={add} />
      <main className="mx-auto max-w-[95rem] px-4 pb-36 pt-7 md:pb-10 md:pl-40 md:pr-6">{children}</main>
    </CurrencyProvider>
  );
}
