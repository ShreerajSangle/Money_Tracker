import { Banknote, Coins, KeyRound, Landmark, LogOut, SunMoon } from "lucide-react";
import Link from "next/link";
import { correctBalance, saveCurrency, saveSettings } from "@/app/actions/money";
import { signOut, signOutEverywhere } from "@/app/actions/session";
import { toggleTheme } from "@/app/actions/theme";
import { ActionForm } from "@/components/action-form";
import { Badge, Card } from "@/components/card";
import { CurrencySelect } from "@/components/currency-select";
import { AuthenticatorForm } from "@/components/forms";
import { Amount } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PaySettings } from "@/components/pay-settings";
import { requireMember } from "@/lib/access";
import { paydayAfter, todayIn } from "@/lib/money/dates";
import { amountText, currencies, moneyIn, type Currency } from "@/lib/money/format";

export const metadata = { title: "Account" };

export default async function Page() {
  const { db, member } = await requireMember("/account");
  const [{ data }, settings, balance] = await Promise.all([
    db.auth.mfa.listFactors(),
    db.from("settings").select("payday_weekday, pay_cadence, pay_anchor, time_zone, currency, typical_pay_cents, cushion_cents").maybeSingle(),
    db.from("bank_balance").select("balance_cents").maybeSingle(),
  ]);
  if (settings.error || balance.error) throw new Error("Could not load your settings");
  const pay = settings.data;
  const count = data?.totp.length ?? 0;
  return (
    <>
      <PageHead today={pay ? todayIn(pay.time_zone) : undefined} title={`Hello, ${member.display_name}.`} remark={count < 2 ? "Add a spare key." : "All locked up."} />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card title="Authenticators" icon={KeyRound} badge={<Badge good={count > 1}>{count} connected</Badge>}>
          <p className="mb-2 text-soft">
            {count < 2 ? "There are no backup codes. Add a second authenticator, on another device if you can, so losing your phone doesn’t lock you out." : "You have a spare, so losing one device won’t lock you out."}
          </p>
          <AuthenticatorForm label="Add another" />
        </Card>
        {pay ? (
          <>
            <Card title="Pay and cushion" icon={Banknote}>
              <ActionForm action={saveSettings} submit="Save" key={JSON.stringify(pay)}>
                <PaySettings cadence={pay.pay_cadence} payday={pay.payday_weekday} next={paydayAfter(todayIn(pay.time_zone), { cadence: pay.pay_cadence, anchor: pay.pay_anchor })} typical={amountText(pay.typical_pay_cents)} cushion={amountText(pay.cushion_cents)} />
              </ActionForm>
            </Card>
            <Card title="Currency" icon={Coins}>
              <p className="mb-4 text-soft">Amounts show in {currencies[pay.currency as Currency].sign}, for you only.</p>
              <ActionForm action={saveCurrency} key={pay.currency} submit="Change currency" buttonClass="button button-quiet" ask="Change the sign beside every amount? The numbers stay the same, nothing is converted.">
                <CurrencySelect value={pay.currency} hint="Changes the sign, not the numbers: 500 stays 500. You can switch back any time." />
              </ActionForm>
            </Card>
            <Card title="Match your bank" icon={Landmark}>
              <p className="mb-4 text-soft">Your main account holds {moneyIn(pay.currency).money(Number(balance.data?.balance_cents ?? 0))} here. If your bank says something else, enter that and we’ll record the difference.</p>
              <ActionForm action={correctBalance} submit="Correct the balance" buttonClass="button button-quiet"><Amount label="Balance at the bank" name="balance" placeholder="620.50" required /></ActionForm>
            </Card>
          </>
        ) : (
          <Card title="Your money" icon={Landmark}>
            <p className="mb-4 text-soft">You’re in. Next, tell the app what you have and when you’re paid.</p>
            <Link href="/start" className="button self-start">Set up your money</Link>
          </Card>
        )}
        <Card title="Signed in" icon={LogOut}>
          <p className="mb-4 text-soft">Lost a device or noticed something odd? End every session at once.</p>
          <div className="flex flex-wrap gap-2">
            <form action={signOut}><button className="button">Sign out</button></form>
            <form action={signOutEverywhere}><button className="button button-quiet">Sign out everywhere</button></form>
          </div>
        </Card>
        <Card title="Appearance" icon={SunMoon}>
          <div className="flex flex-wrap gap-2">
            <form action={toggleTheme}><button className="button button-quiet">Switch light or dark</button></form>
            {member.role === "owner" && <Link href="/admin" className="button button-quiet md:hidden">Admin</Link>}
          </div>
        </Card>
      </div>
    </>
  );
}
