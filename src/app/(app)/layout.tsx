import { cookies } from "next/headers";
import { CurrencyProvider } from "@/components/currency";
import { Menu } from "@/components/menu";
import { SiteFooter } from "@/components/site-footer";
import { Toasts } from "@/components/toast";
import { Logo } from "@/components/water";
import { getAccess } from "@/lib/access";
import { todayIn } from "@/lib/money/dates";
import { loadBasics } from "@/lib/money/load";
import { photosFor } from "@/lib/smart/suggest";

/** What the phone's Add button needs. Null until setup is done. */
async function addDetails() {
  const { db, step } = await getAccess();
  if (step !== "ok") return null;
  // The same request the page makes, so opening a page reads these once. A failure is the page's to report.
  const [basics, shared] = await Promise.all([
    loadBasics(db).catch(() => null),
    db.from("transactions").select("people").gte("people", 2).order("occurred_on", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!basics?.settings || !basics.openedOn) return null;
  const { settings } = basics;
  return {
    choices: basics.categories.map(({ id, name, icon, color }) => ({ id, name, icon, color })), savings: basics.savings.map(({ id, name }) => ({ id, name })), lastPeople: (shared.data?.people ?? null) as number | null,
    today: todayIn(settings.time_zone), since: basics.openedOn, currency: settings.currency, zone: settings.time_zone, photos: photosFor(settings.smart_since),
  };
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Pages do their own access checks. This only decides what the menu shows.
  const [{ member }, add, jar] = await Promise.all([getAccess(), addDetails(), cookies()]);
  return (
    <CurrencyProvider currency={add?.currency ?? "EUR"} zone={add?.zone}>
      <Menu owner={member?.role === "owner"} dark={jar.get("theme")?.value === "dark"} add={add} />
      <div className="px-4 pb-32 pt-4 md:pb-6 md:pl-40 md:pr-6 md:pt-7">
        <div className="mx-auto max-w-[80rem]">
          <Logo className="mb-4 md:hidden" />
          <main>{children}</main>
          <SiteFooter className="mt-10" />
        </div>
      </div>
      <Toasts />
    </CurrencyProvider>
  );
}
