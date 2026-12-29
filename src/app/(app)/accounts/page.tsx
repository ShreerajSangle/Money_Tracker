import { ArrowLeftRight, Pencil, Plus, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { Sheet } from "@/components/action-form";
import { Card, More } from "@/components/card";
import { LineChart } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { AddPay, BalanceForm, EditSheet, RemoveMovement, SavingsForm, TransferForm } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { bankView } from "@/lib/money/bank";
import { addDays } from "@/lib/money/dates";
import { dayLabel, monthName, shortDay, weekdayShort } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";

export const metadata = { title: "Accounts" };
type Savings = Money["savings"][number];

/** Changes one account, from a pencil or from the amount itself. */
function EditAccount({ id, m, amount }: { id: string | null; m: Money; amount?: string }) {
  const s = m.savings.find((a) => a.id === id);
  if (!s) return <EditSheet title="Edit main account" name="Main account" amount={amount}><BalanceForm cents={m.balanceCents} /></EditSheet>;
  return <EditSheet title="Edit savings account" name={s.name} amount={amount} remove={{ table: "savings", id: s.id, ask: `Delete ${s.name}? Your transfers to and from it are removed, which returns ${m.money(s.inCents - s.outCents)} to your main account here.` }}><SavingsForm account={s} /></EditSheet>;
}

/** What is in one savings account, and what was moved in and out of it. */
function SavingsCard({ account: s, m }: { account: Savings; m: Money }) {
  const { money } = m;
  const moves = m.recent.filter((t) => t.kind === "savings" && (t.savings_id === s.id || t.to_savings_id === s.id)).slice(0, 5);
  const due = m.bills.find((b) => b.savingsId === s.id && b.next <= addDays(m.today, 14));
  return (
    <Card title={s.name} badge={<EditAccount id={s.id} m={m} />}>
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
  const { past, ahead, spends, lowest } = bankView(m, month ? addDays(today, -14) : m.week, until), spent = new Map(spends.map((s) => [s.day, s.cents]));
  const savings = m.savings.map(({ id, name }) => ({ id, name })), all = m.accounts.reduce((n, a) => n + a.balanceCents, 0);
  const addPay = <AddPay savings={savings} today={today} since={m.openedOn} choices={m.budgets} />;
  const addSavings = <Sheet title="Add a savings account" className="button button-quiet" trigger={<><Plus aria-hidden size={18} />Add a savings account</>}><SavingsForm /></Sheet>;

  return (
    <>
      <PlanTabs here="/accounts" />
      <PageHead today={today} title={`${money(all)} in all.`} remark={lowest.cents < 0 ? "It dips below zero ahead." : m.savings.length ? "Across every account." : "In your main account."}
        action={(
          <div className="flex flex-wrap gap-2">
            <Sheet title="Salary received" trigger={<><Wallet aria-hidden size={18} />Salary received</>}>{addPay}</Sheet>
            {savings.length > 0 && <Sheet title="Move money" className="button button-quiet" trigger={<><ArrowLeftRight aria-hidden size={18} />Move money</>}><TransferForm savings={savings} today={today} since={m.openedOn} /></Sheet>}
          </div>
        )}
      />
      <div className="screen">
        <div className="stack">
          <Card title="Main account" badge={(
            <div className="flex w-full items-center justify-between gap-1 sm:w-auto">
              <nav aria-label="How far to look" className="flex gap-1">
                <Link href="/accounts" scroll={false} className="chip small" aria-current={!month}>{weeklyPay || !fixed ? "This week" : "To payday"}</Link>
                <Link href="/accounts?view=month" scroll={false} className="chip small" aria-current={month}>4 weeks</Link>
              </nav>
              <EditAccount id={null} m={m} />
            </div>
          )}>
            <DotNumber value={moneyRound(m.balanceCents)} className="h-11 self-start" />
            <LineChart past={past} ahead={ahead} spends={spends} say={(p) => `${p.day === today ? "Today" : `${weekdayShort(p.day)} ${shortDay(p.day)}`}, ${moneyRound(p.cents)}${spent.get(p.day) ? `, ${money(spent.get(p.day)!)} spent` : ""}`} mark={{ point: lowest, text: `Lowest ${money(lowest.cents)}, ${shortDay(lowest.day)}` }}
              label={`Your main account holds ${money(m.balanceCents)} today. The lowest point ahead is ${money(lowest.cents)} on ${shortDay(lowest.day)}.`}
              from={dayLabel(past[0].day, today)} to={shortDay(until)} />
            <p className="small mt-3 text-soft">Dotted is what’s ahead: bills, debt payments and your typical pay. Everyday spending isn’t included there. The bars are what you spent each day.</p>
          </Card>
          {m.savings.map((s) => <SavingsCard key={s.id} account={s} m={m} />)}
        </div>
        <div className="stack">
          <Card title="Your accounts">
            <dl>
              {m.accounts.map((a) => <div key={a.id} className="flex items-center justify-between gap-4"><dt className="min-w-0 truncate">{a.name}</dt><dd className="-mr-2.5"><EditAccount id={a.id} m={m} amount={money(a.balanceCents)} /></dd></div>)}
            </dl>
            {/* Totals of what was entered, so they change through the entries. */}
            <dl className="mt-2 border-t border-line pt-2">
              {([["Received this week", m.receivedWeekCents], ["Received this month", m.receivedMonthCents]] as const).map(([name, cents]) => (
                <div key={name} className="flex items-center justify-between gap-4">
                  <dt className="text-soft">{name}</dt>
                  <dd className="-mr-2.5">{cents
                    ? <Link href="/reports#earned" className="amount-button" aria-label={`Edit salary, ${name.toLowerCase()} ${money(cents)}`}><Pencil aria-hidden size={14} />{money(cents)}</Link>
                    : <Sheet title="Salary received" className="amount-button" label={`Add salary, ${name.toLowerCase()} ${money(cents)}`} trigger={<><Plus aria-hidden size={14} />{money(cents)}</>}>{addPay}</Sheet>}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 grid gap-1.5 justify-items-start">
              {addSavings}
              {!m.savings.length && <p className="small text-soft">Keep bill money somewhere else? Record what you move, and see what’s left.</p>}
              <More href="/reports#own">What you own and owe</More>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
