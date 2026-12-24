import { CalendarCheck, CalendarClock, ChartLine, PiggyBank, Plus, ReceiptText, Repeat, Undo2, WalletCards } from "lucide-react";
import { moveSavings, payBill, saveBill, saveSavings } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, dayLabel, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, PayTick, RemoveMovement, Select, SharedAmount } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays } from "@/lib/money/dates";
import { amountText, euro, euroRound, monthName, percent, plural, shortDay } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney, type Money } from "@/lib/money/load";
import { forecast } from "@/lib/money/plan";

export const metadata = { title: "Bills" };
type Bill = Money["bills"][number];
const every = { weekly: "each week", monthly: "each month", yearly: "each year" };

type Savings = Money["savings"][number];

function BillForm({ bill, m }: { bill?: Bill; m: Money }) {
  const { today, savings } = m;
  return (
    <ActionForm action={saveBill} hidden={{ id: bill?.id ?? "" }} submit={bill ? "Save" : "Add bill"}>
      <Field label="Name" name="name" defaultValue={bill?.name} maxLength={60} placeholder="Internet" autoComplete="off" required />
      <SharedAmount kind="bill" defaultValue={bill && amountText(bill.totalCents ?? bill.shareCents)} now={bill?.people ? { people: bill.people, paidAll: bill.paysAll } : undefined} lastPeople={m.lastPeople} />
      <Select label="How often" name="cadence" defaultValue={bill?.cadence ?? "monthly"} options={[["monthly", "Every month"], ["weekly", "Every week"], ["yearly", "Every year"]]} />
      <Field label="Next due" name="due" type="date" defaultValue={bill?.next} min={bill && bill.next < today ? bill.next : today} required />
      {savings.length > 0 && (
        <div>
          <Select label="Where you keep money for it" name="savings" defaultValue={bill?.savingsId ?? ""} options={[["", "In the bank"], ...savings.map((s): [string, string] => [s.id, `In ${s.name}`])]} />
          <p className="small mt-1.5 text-soft">If it’s in savings, that money counts first, so it isn’t held back twice.</p>
        </div>
      )}
      <IconPicker value={bill?.icon ?? "receipt"} />
    </ActionForm>
  );
}

function SavingsForm({ account }: { account?: Savings }) {
  return (
    <ActionForm action={saveSavings} hidden={{ id: account?.id ?? "" }} submit={account ? "Save" : "Add account"}>
      <Field label="Name" name="name" defaultValue={account?.name} maxLength={60} placeholder="Backup account" autoComplete="off" required />
      <Amount label="In it now" name="balance" defaultValue={account && amountText(account.balanceCents)} placeholder="0" required hint={account ? "Got interest, or doesn’t match your bank? Enter the real amount. Your transfers stay as they are." : "This is separate from the balance of your main account."} />
    </ActionForm>
  );
}

/** What is in one savings account, a way to move money both ways, and what was moved. */
function SavingsCard({ account: s, m }: { account: Savings; m: Money }) {
  const moves = m.recent.filter((t) => t.savings_id === s.id).slice(0, 5);
  const due = m.bills.find((b) => b.savingsId === s.id && b.next <= addDays(m.today, 14));
  return (
    <Card title={s.name} icon={PiggyBank} className="lg:col-span-4" badge={(
      <EditSheet title="Edit savings account" name={s.name} remove={{ table: "savings", id: s.id, ask: `Delete ${s.name}? Your transfers to and from it are removed, which returns ${euro(s.inCents - s.outCents)} to your bank balance here.` }}><SavingsForm account={s} /></EditSheet>
    )}>
      <div className="grid gap-x-10 gap-y-8 md:grid-cols-3">
        <section aria-label={`In ${s.name}`}>
          <DotNumber value={euro(s.balanceCents)} className="h-11" />
          <p className="mt-3 text-soft">left in savings</p>
          <dl className="mt-6 grid gap-2">
            {([[`Moved in, ${monthName(m.today)}`, s.monthInCents], [`Taken out, ${monthName(m.today)}`, s.monthOutCents], ["Moved in so far", s.inCents], ["Taken out so far", s.outCents]] as const)
              .map(([name, cents]) => <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className="font-semibold">{euro(cents)}</dd></div>)}
          </dl>
        </section>
        <ActionForm action={moveSavings} hidden={{ id: s.id }} className="grid content-start gap-3" submit="Move it">
          <fieldset>
            <legend className="mb-1.5 font-medium">Move money</legend>
            <div className="flex flex-wrap gap-1.5">
              {([["in", "Into savings"], ["out", "Back to the bank"]] as const).map(([value, text]) => <label key={value} className="chip"><input type="radio" name="way" value={value} defaultChecked={value === "in"} className="sr-only" />{text}</label>)}
            </div>
          </fieldset>
          <Amount label="How much" name="amount" placeholder="100" required />
          <Field label="Day you moved it" name="day" type="date" defaultValue={m.today} min={m.openedOn} max={m.today} required />
          {due && <p className="small text-soft">{due.name} needs {euro(due.cents)} {due.next < m.today ? "now, it’s late" : `by ${shortDay(due.next)}`}.</p>}
        </ActionForm>
        <section aria-label="Latest transfers">
          <h3 className="mb-2 font-medium">Latest transfers</h3>
          {moves.length === 0 ? <p className="text-soft">None yet. Moving money here isn’t spending, and moving it back isn’t income.</p> : (
            <ul className="divide-y divide-line">
              {moves.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-1.5">
                  <div className="min-w-0 flex-1"><p className="font-medium">{t.delta_cents < 0 ? "Into savings" : "Back to the bank"}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
                  <span className="font-semibold">{euro(Math.abs(t.delta_cents))}</span>
                  <RemoveMovement id={t.id} label={`Undo moving ${euro(Math.abs(t.delta_cents))} ${t.delta_cents < 0 ? "into" : "out of"} ${s.name}`}><Undo2 aria-hidden size={18} /></RemoveMovement>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Card>
  );
}

export default async function Page() {
  const m = await loadMoney("/bills");
  const { bills, today, nextPayday, safe } = m;
  const add = <Sheet title="Add a bill" trigger={<><Plus aria-hidden size={18} />Add a bill</>}><BillForm m={m} /></Sheet>;
  const addSavings = <Sheet title="Add a savings account" className="button button-quiet" trigger={<><Plus aria-hidden size={18} />Add a savings account</>}><SavingsForm /></Sheet>;
  const byThen = m.pay.cadence === "irregular" ? "this week" : "before payday";
  // The next due date follows from the latest payment, so only that one can be undone.
  const canUndo = (t: { bill_id: string | null; due_on: string | null }) => !t.bill_id || bills.some((b) => b.id === t.bill_id && b.lastDue === t.due_on);
  const paid = m.recent.filter((t) => t.kind === "bill").slice(0, 6);
  if (bills.length === 0 && paid.length === 0 && m.savings.length === 0) {
    return (
      <>
        <PageHead today={today} title="No bills yet." remark="Add them once." />
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Your first bill" icon={ReceiptText}><Empty title="Phone, music, internet, rent." action={add}>We split each one over your paydays, so the money is already there when it’s due.</Empty></Card>
          <Card title="Savings" icon={PiggyBank}><Empty title="Keep bill money in another account?" action={addSavings}>Record what you move there and back, and see what’s left. Skip this if you don’t.</Empty></Card>
        </div>
      </>
    );
  }

  const before = bills.filter((b) => b.next < nextPayday), after = bills.filter((b) => b.next >= nextPayday);
  const beforeCents = before.reduce((n, b) => n + b.cents, 0), next = bills[0];
  const until = addDays(today, 28);
  const line = forecast(m.balanceCents, today, until, m.expected(addDays(until, 1)).filter((c) => !c.debt));
  // Savings kept for a bill count towards it, so only the rest has to be in the bank.
  const needCents = -m.expected(nextPayday).filter((c) => !c.debt).reduce((n, c) => n + c.cents, 0);
  const last = line.at(-1)!, enough = m.balanceCents >= needCents;
  const cost = subscriptionCost(bills.map((b) => ({ cents: b.shareCents, cadence: b.cadence })));
  const heldOf = bills.reduce((n, b) => n + Math.max(b.cents, b.heldCents), 0), inSavings = bills.reduce((n, b) => n + b.heldCents, 0) - safe.billsCents;

  return (
    <>
      <PageHead today={today}
        title={beforeCents ? `${euro(beforeCents)} of bills ${byThen}.` : `No bills ${byThen}.`}
        remark={enough ? (beforeCents ? "You have enough." : "Nothing to worry about.") : `You’re ${euro(needCents - m.balanceCents)} short.`}
        facts={next && [<>{next.name} is next, <b>{dayLabel(next.next, today)}</b></>, <><b>{euro(safe.billsCents)}</b> set aside</>, <>{m.pay.cadence === "irregular" ? "A new week" : "Payday"} in <b>{plural(safe.days, "day")}</b></>]}
        action={<div className="flex flex-wrap gap-2">{add}{addSavings}</div>}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Set aside" icon={WalletCards} tone="midnight" className="min-h-72">
          <Water level={heldOf ? (safe.billsCents / heldOf) * 0.7 : 0} />
          <DotNumber value={euroRound(safe.billsCents)} className="h-11 self-start" />
          <p className="mt-3">held back in the bank</p>
          {inSavings > 0 && <p className="mt-1 text-soft">{euro(inSavings)} more is in savings</p>}
          <p className="small mt-auto pt-8">Each payday adds a share, so every bill is covered by the last payday before it’s due.</p>
        </Card>
        {next && (
          <Card title={next.name} icon={CalendarClock} tone="umber" badge={<Badge>{next.next < today ? "Late" : dayLabel(next.next, today)}</Badge>}>
            <DotNumber value={euro(next.cents)} className="h-11 self-start" />
            <p className="mb-6 mt-3 text-soft">{every[next.cadence]}{next.totalCents !== null && `, ${next.paysAll ? `your share is ${euro(next.shareCents)}` : `your share of ${euro(next.totalCents)}`}`}</p>
            <div className="mt-auto grid gap-3">
              <p className="flex justify-between"><span>Set aside</span><span className="font-semibold">{euro(Math.min(next.heldCents, next.cents))}</span></p>
              <Bar value={next.heldCents} of={next.cents} color="var(--coin)" label={`Set aside for ${next.name}`} />
              <ActionForm action={payBill} hidden={{ id: next.id, due: next.next }} className="mt-3 grid gap-2" submit="Mark paid" />
            </div>
          </Card>
        )}
        <Card title="Bank after bills" icon={ChartLine} tone="burgundy" className="lg:col-span-2" badge={<Badge good={last.cents >= 0}>{last.cents >= 0 ? "Enough" : "Not enough yet"}</Badge>}>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={euroRound(last.cents)} className="h-11" /><p className="text-soft">in 4 weeks,<br />from {euro(m.balanceCents)} today</p></div>
          <LineChart ahead={line} steps mark={{ point: last, text: `${shortDay(last.day)}, ${euro(last.cents)}` }} label={`After four weeks of bills the bank balance would be ${euro(last.cents)}, before any pay.`} from="Today" to={shortDay(until)} />
          <p className="small mt-2 text-soft">Bills only. Your pay and spending aren’t included.</p>
        </Card>
        {m.savings.map((s) => <SavingsCard key={s.id} account={s} m={m} />)}
        <Card title="All bills" icon={ReceiptText} className="lg:col-span-2" badge={<Badge>{plural(bills.length, "bill")}</Badge>}>
          {bills.length === 0 && <Empty title="No bills left." action={add}>Add one to start setting money aside again.</Empty>}
          <div className="grid gap-6">
            {([[m.pay.cadence === "irregular" ? "This week" : "Before payday", before], [m.pay.cadence === "irregular" ? "Later" : "After payday", after]] as const).filter(([, list]) => list.length).map(([title, list]) => (
              <div key={title}>
                <h3 className="flex justify-between border-b border-line pb-2 font-medium text-soft"><span>{title}</span><span className="text-ink">{euro(list.reduce((n, b) => n + b.cents, 0))}</span></h3>
                <ul>
                  {list.map((b) => (
                    <li key={b.id} className="flex items-center gap-2 py-1.5">
                      <ItemIcon icon={b.icon} color={b.color} />
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{b.name}</p><p className={`small ${b.next < today ? "font-semibold text-alert" : "text-soft"}`}>{b.next < today ? `Late, due ${shortDay(b.next)}` : dayLabel(b.next, today)}{b.totalCents !== null && (b.paysAll ? `, your share ${euro(b.shareCents)}` : `, share of ${euro(b.totalCents)}`)}</p></div>
                      <span className="font-semibold">{euro(b.cents)}</span>
                      <EditSheet title="Edit bill" name={b.name} remove={{ table: "bills", id: b.id, ask: `Delete ${b.name}? Payments you’ve already made stay in your history.` }}><BillForm bill={b} m={m} /></EditSheet>
                      <PayTick kind="bill" id={b.id} due={b.next} name={b.name} cents={b.cents} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
        <Card title="What they cost" icon={Repeat} badge={m.received.full && <Badge>{percent(cost.monthCents, m.received.cents)}% of {monthName(m.received.month)}’s pay</Badge>}>
          <DotNumber value={euroRound(cost.monthCents)} className="h-11 self-start" />
          <p className="mb-6 mt-3 text-soft">a month, or {euroRound(cost.yearCents)} a year</p>
          <Split label="Monthly cost of each bill" parts={[...bills].map((b) => ({ name: b.name, cents: subscriptionCost([{ cents: b.shareCents, cadence: b.cadence }]).monthCents, color: `var(--${b.color})` })).sort((a, b) => b.cents - a.cents)} />
        </Card>
        <Card title="Paid" icon={CalendarCheck} tone="moss" className="self-start">
          {paid.length === 0 ? <Empty title="Nothing paid yet.">Tick a bill when it leaves your bank. You can undo it here.</Empty> : (
            <ul className="divide-y divide-line">
              {paid.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{euro(-t.delta_cents)}{t.total_cents !== null && ` of ${euro(t.total_cents)}`}, {dayLabel(t.occurred_on, today)}</p></div>
                  {canUndo(t) && <RemoveMovement id={t.id} label={`Undo paying ${t.label}`}><Undo2 aria-hidden size={18} /></RemoveMovement>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
