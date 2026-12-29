import { Banknote, Coins, KeyRound, Landmark, LogOut, ScanText, SunMoon } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { setSmart } from "@/app/actions/drafts";
import { correctBalance, saveCurrency, saveSettings } from "@/app/actions/money";
import { signOut, signOutEverywhere } from "@/app/actions/session";
import { toggleMotion } from "@/app/actions/theme";
import { ActionForm } from "@/components/action-form";
import { Badge, Card } from "@/components/card";
import { CurrencySelect } from "@/components/currency-select";
import { AuthenticatorForm } from "@/components/forms";
import { Amount } from "@/components/money-fields";
import { ThemeForm } from "@/components/look";
import { PageHead } from "@/components/page-head";
import { PaySettings } from "@/components/pay-settings";
import { requireMember } from "@/lib/access";
import { paydayAfter, todayIn } from "@/lib/money/dates";
import { amountText, currencies, moneyIn, percent, plural, type Currency } from "@/lib/money/format";
import { allRows } from "@/lib/money/load";
import { env } from "@/lib/env";
import { WhatIsSent } from "@/components/what-is-sent";
import { MIN_EXAMPLES } from "@/lib/smart/classifier";
import { reviewedBy, scoreOf } from "@/lib/smart/suggest";

export const metadata = { title: "Account" };

export default async function Page() {
  const { db, member } = await requireMember("/account");
  const [look, { data }, settings, balance] = await Promise.all([
    cookies(),
    db.auth.mfa.listFactors(),
    db.from("settings").select("payday_weekday, pay_cadence, pay_anchor, time_zone, currency, typical_pay_cents, cushion_cents, smart_since").maybeSingle(),
    db.from("bank_balance").select("balance_cents").maybeSingle(),
  ]);
  if (settings.error || balance.error) throw new Error("Could not load your settings");
  const pay = settings.data;
  const count = data?.totp.length ?? 0, on = !!pay?.smart_since;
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
              <ActionForm action={saveCurrency} key={pay.currency} submit="Change currency" buttonClass="button button-quiet" ask="Change the sign beside every amount? The numbers stay the same, nothing is converted." yes="Change it">
                <CurrencySelect value={pay.currency} hint="Changes the sign, not the numbers: 500 stays 500. You can switch back any time." />
              </ActionForm>
            </Card>
            <Card title="Smart entry" icon={ScanText} badge={<Badge good={on}>{on ? "On" : "Off"}</Badge>}>
              <p className="text-soft">Reads photos and PDFs, and suggests what unclear payments were for. You approve everything before it counts.</p>
              <WhatIsSent />
              {!env.groqKey && <p className="small mb-3 text-soft">This site has no Groq key yet, so nothing is sent and photos can’t be read. Statements work.</p>}
              <ActionForm action={setSmart} hidden={on ? {} : { on: "1" }} key={String(on)} submit={on ? "Turn it off" : "Turn it on"} buttonClass={on ? "button button-quiet" : "button"} />
              {/* Slower to work out, so the rest of the page doesn’t wait for it. */}
              <Suspense><Score db={db} /></Suspense>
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
          <Link href="/account/delete" className="link mt-4 inline-flex min-h-11 items-center self-start">Delete your account</Link>
        </Card>
        <Card title="Appearance" icon={SunMoon}>
          <div className="flex flex-wrap gap-2">
            <ThemeForm dark={look.get("theme")?.value === "dark"} className="button button-quiet" words="Switch light or dark" />
            <form action={toggleMotion}><button className="button button-quiet">{look.get("motion")?.value === "still" ? "Let the background move" : "Keep the background still"}</button></form>
            {member.role === "owner" && <Link href="/admin" className="button button-quiet md:hidden">Admin</Link>}
          </div>
        </Card>
      </div>
    </>
  );
}

/** How often its suggestions needed no correction. Shown once there is something to say. */
async function Score({ db }: { db: Awaited<ReturnType<typeof requireMember>>["db"] }) {
  const [reviewed, refiled, budgets] = await Promise.all([
    reviewedBy(db), db.rpc("refiled_payments"),
    allRows<{ id: string; name: string }>((a, b) => db.from("categories").select("id, name").order("id").range(a, b)),
  ]);
  const score = scoreOf(reviewed, Number(refiled.data ?? 0), budgets);
  if (refiled.error || !score.reviewed) return null;
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p><b>{percent(score.right, score.reviewed)}%</b> of {plural(score.reviewed, "suggestion")} needed no correction.</p>
      <p className="small mt-1 text-soft">{plural(score.dismissed, "warning")} dismissed, {plural(score.changedLater, "payment")} refiled after approving.</p>
      <p className="small mt-3 text-soft">{score.trial.reviewed < MIN_EXAMPLES ? `Your own model is tested once you’ve approved ${MIN_EXAMPLES}. You’re at ${score.trial.reviewed}.`
        : `Your own model, tested on ${score.trial.tested} entries it hadn’t seen: ${plural(score.trial.mistakes, "mistake")}, next to ${score.trial.baseMistakes} without it. On salary, transfers, refunds and money paid back: ${score.trial.costly}, next to ${score.trial.baseCostly}. ${score.trial.better ? "It’s in use." : "It isn’t used, because it isn’t better."}`}</p>
      <a href="/account/examples" className="button button-quiet mt-4">Download entries</a>
    </div>
  );
}
