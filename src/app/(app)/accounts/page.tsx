import { ArrowLeftRight, Plus, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { Sheet } from "@/components/action-form";
import { Badge, Card } from "@/components/card";
import { Compare, LineChart } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { AddPay, EditSheet, RemoveMovement, SavingsForm, TransferForm } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { addDays, paydaysBetween, type Day } from "@/lib/money/dates";
import { dayLabel, monthName, shortDay } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";
import { forecast, history } from "@/lib/money/plan";

export const metadata = { title: "Accounts" };
type Savings = Money["savings"][number];

/** Bills, debt payments and typical pay expected before `until`. */
function changesBefore(m: Money, until: Day) {
  const paydays = m.pay.cadence === "irregular" ? [] : paydaysBetween(m.nextPayday, until, m.pay).filter((day) => !m.answered.has(day));
  return [...m.expected(until), ...paydays.map((day) => ({ day, cents: m.settings.typical_pay_cents }))];
}

/** What is in one savings account, and what was moved in and out of it. */
function SavingsCard({ account: s, m }: { account: Savings; m: Money }) {
  const { money } = m;
  const moves = m.recent.filter((t) => t.kind === "savings" && (t.savings_id === s.id || t.to_savings_id === s.id)).slice(0, 5);
  const due = m.bills.find((b) => b.savingsId === s.id && b.next <= addDays(m.today, 14));
  return (
    <Card title={s.name} badge={(
      <EditSheet title="Edit savings account" name={s.name} remove={{ table: "savings", id: s.id, ask: `Delete ${s.name}? Your transfers to and from it are removed, which returns ${money(s.inCents - s.outCents)} to your main account here.` }}><SavingsForm account={s} /></EditSheet>
    )}>
      <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
        <section aria-label={`In ${s.name}`}>
          <DotNumber value={money(s.balanceCents)} className="h-11" />
          <p className="mt-3 text-soft">in this account now</p>
          <dl className="mt-6 grid gap-2">
            {([["Opening balance", s.startCents], ["Moved in", s.inCents], ["Taken out", s.outCents], ...(s.earnedCents ? [["Salary paid in", s.earnedCents]] as const : []), ...(s.correctedCents ? [["Corrections", s.correctedCents]] as const : [])] as const)
              .map(([name, cents]) => <div key={name} className="flex justify-between gap-3"><dt className="min-w-0">{name}</dt><dd className="font-semibold">{money(cents)}</dd></div>)}
          </dl>
          {due && <p className="mt-4 font-medium">{due.name} needs {money(due.cents)} {due.next < m.today ? "now, it’s late" : `by ${shortDay(due.next)}`}.</p>}
          {(s.monthInCents > 0 || s.monthOutCents > 0) && <p className="small mt-4 text-soft">In {monthName(m.today)}, {money(s.monthInCents)} moved in and {money(s.monthOutCents)} was taken out.</p>}
        </section>
        <section aria-label="Latest transfers">
          <h3 className="mb-2 font-medium">Latest transfers</h3>
          {moves.length === 0 ? <p className="text-soft">None yet. Moving money isn’t spending, and it isn’t income.</p> : (
            <ul className="divide-y divide-line">
              {moves.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-1.5">
                  <div className="min-w-0 flex-1"><p className="font-medium">{m.transferText(t)}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
                  <span className="amount font-semibold">{money(Math.abs(t.delta_cents))}</span>
                  <RemoveMovement id={t.id} label={`Undo ${money(Math.abs(t.delta_cents))}, ${m.transferText(t)}`}><Undo2 aria-hidden size={18} /></RemoveMovement>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Card>
  );
}

/** Where the money is, and what is on its way in and out. */
export default async function Page({ searchParams }: PageProps<"/accounts">) {
  const [m, { view }] = await Promise.all([loadMoney("/accounts"), searchParams]);
  const { money, moneyRound, safe, today } = m;
  const month = view === "month", fixed = m.pay.cadence !== "irregular", weeklyPay = m.pay.cadence === "weekly";
  const until = addDays(today, month ? 28 : safe.days);
  const from = [month ? addDays(today, -14) : m.week, m.openedOn].sort().at(-1)!;
  const past = history(m.balanceCents, from > today ? today : from, today, m.recent.filter((t) => t.kind !== "opening").map((t) => ({ day: t.occurred_on, cents: t.bank_cents })));
  const ahead = forecast(m.balanceCents, today, until, changesBefore(m, addDays(until, 1)));
  const lowest = ahead.slice(1).reduce((a, b) => (b.cents < a.cents ? b : a));
  const savings = m.savings.map(({ id, name }) => ({ id, name })), all = m.accounts.reduce((n, a) => n + a.balanceCents, 0);
  const inGoals = m.goals.reduce((n, g) => n + g.savedCents, 0), owe = m.debts.reduce((n, d) => n + d.owedCents, 0), owedToMe = m.owed.reduce((n, o) => n + o.owed_cents, 0), own = all + inGoals + owedToMe - owe;
  const addSavings = <Sheet title="Add a savings account" className="button button-quiet" trigger={<><Plus aria-hidden size={18} />Add a savings account</>}><SavingsForm /></Sheet>;

  return (
    <>
      <PlanTabs here="/accounts" />
      <PageHead today={today} title={`${money(all)} in all.`} remark={lowest.cents < 0 ? "It dips below zero ahead." : m.savings.length ? "Across every account." : "In your main account."}
        action={(
          <div className="flex flex-wrap gap-2">
            <Sheet title="Salary received" trigger={<><Wallet aria-hidden size={18} />Salary received</>}><AddPay savings={savings} today={today} since={m.openedOn} choices={m.budgets} /></Sheet>
            {savings.length > 0 && <Sheet title="Move money" className="button button-quiet" trigger={<><ArrowLeftRight aria-hidden size={18} />Move money</>}><TransferForm savings={savings} today={today} since={m.openedOn} /></Sheet>}
          </div>
        )}
      />
      <div className="screen">
        <div className="stack">
          <Card title="Main account" badge={(
            <nav aria-label="How far to look" className="flex gap-1">
              <Link href="/accounts" scroll={false} className="chip small" aria-current={!month}>{weeklyPay || !fixed ? "This week" : "To payday"}</Link>
              <Link href="/accounts?view=month" scroll={false} className="chip small" aria-current={month}>4 weeks</Link>
            </nav>
          )}>
            <DotNumber value={moneyRound(m.balanceCents)} className="h-11 self-start" />
            <LineChart past={past} ahead={ahead} mark={{ point: lowest, text: `Lowest ${money(lowest.cents)}, ${shortDay(lowest.day)}` }}
              label={`Your main account holds ${money(m.balanceCents)} today. The lowest point ahead is ${money(lowest.cents)} on ${shortDay(lowest.day)}.`}
              from={dayLabel(past[0].day, today)} to={shortDay(until)} />
            <p className="small mt-3 text-soft">Dotted is what’s ahead: bills, debt payments and your typical pay. Everyday spending isn’t included.</p>
          </Card>
          {m.savings.map((s) => <SavingsCard key={s.id} account={s} m={m} />)}
        </div>
        <div className="stack">
          <Card title="Your accounts">
            <dl className="grid gap-2">
              {m.accounts.map((a) => <div key={a.id} className="flex justify-between gap-4"><dt className="min-w-0 truncate">{a.name}</dt><dd className="font-semibold">{money(a.balanceCents)}</dd></div>)}
            </dl>
            <dl className="mt-4 grid gap-2 border-t border-line pt-4">
              {([["Received this week", m.receivedWeekCents], ["Received this month", m.receivedMonthCents]] as const).map(([name, cents]) => <div key={name} className="flex justify-between gap-4"><dt className="text-soft">{name}</dt><dd className="font-semibold">{money(cents)}</dd></div>)}
            </dl>
            <div className="mt-5 grid gap-1.5 justify-items-start">
              {addSavings}
              {!m.savings.length && <p className="small text-soft">Keep bill money somewhere else? Record what you move, and see what’s left.</p>}
            </div>
          </Card>
          <Card title="Own and owe" badge={<Badge>Today</Badge>}>
            <p className="mb-5 text-lg font-medium leading-snug">{money(own)}{owe ? ", less your debts." : ", and nothing owed."}</p>
            <Compare color="var(--done)" rows={[{ name: "In accounts", text: money(all), value: Math.max(0, all) }, ...(inGoals ? [{ name: "In your goals", text: money(inGoals), value: inGoals }] : []), ...(owedToMe ? [{ name: "Owed to you", text: money(owedToMe), value: owedToMe }] : []), ...(owe ? [{ name: "Debts", text: money(-owe), value: owe }] : [])]} />
          </Card>
        </div>
      </div>
    </>
  );
}
