import { CalendarCheck, CalendarClock, ChartLine, PiggyBank, Plus, ReceiptText, Repeat, Undo2, WalletCards } from "lucide-react";
import { payBill, saveBill } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, dayLabel, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { EditSheet, IconPicker, PayTick, RemoveMovement, SavingsForm, Select, SharedAmount, TransferForm } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays } from "@/lib/money/dates";
import { amountText, monthName, percent, plural, shortDay } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney, type Money } from "@/lib/money/load";
import { forecast } from "@/lib/money/plan";

export const metadata = { title: "Bills" };
type Bill = Money["bills"][number];
const every = { weekly: "each week", monthly: "each month", yearly: "each year", once: "once" };

type Savings = Money["savings"][number];

function BillForm({ bill, m }: { bill?: Bill; m: Money }) {
  const { today, savings } = m;
  return (
    <ActionForm action={saveBill} hidden={{ id: bill?.id ?? "" }} submit={bill ? "Save" : "Add bill"}>
      <Field label="Name" name="name" defaultValue={bill?.name} maxLength={60} placeholder="Internet" autoComplete="off" required />
      <SharedAmount kind="bill" defaultValue={bill && amountText(bill.totalCents ?? bill.shareCents)} now={bill?.totalCents ? { people: bill.people, shareCents: bill.shareCents, paidAll: bill.paysAll } : undefined} lastPeople={m.lastPeople} />
      <Select label="How often" name="cadence" defaultValue={bill?.cadence ?? "monthly"} options={[["monthly", "Every month"], ["weekly", "Every week"], ["yearly", "Every year"], ["once", "Just once"]]} />
      <Field label="Next due" name="due" type="date" defaultValue={bill?.next} min={bill && bill.next < today ? bill.next : today} required />
      {savings.length > 0 && (
        <div>
          <Select label="Where you keep money for it" name="savings" defaultValue={bill?.savingsId ?? ""} options={[["", "In my main account"], ...savings.map((s): [string, string] => [s.id, `In ${s.name}`])]} />
          <p className="small mt-1.5 text-soft">If it’s in savings, that money counts first, so it isn’t held back twice.</p>
        </div>
      )}
      <IconPicker value={bill?.icon ?? "receipt"} />
    </ActionForm>
  );
}

/** What is in one savings account, a way to move money both ways, and what was moved. */
function SavingsCard({ account: s, m }: { account: Savings; m: Money }) {
  const { money } = m;
  const moves = m.recent.filter((t) => t.kind === "savings" && (t.savings_id === s.id || t.to_savings_id === s.id)).slice(0, 5);
  const due = m.bills.find((b) => b.savingsId === s.id && b.next <= addDays(m.today, 14));
  return (
    <Card title={s.name} icon={PiggyBank} className="lg:col-span-4" badge={(
      <EditSheet title="Edit savings account" name={s.name} remove={{ table: "savings", id: s.id, ask: `Delete ${s.name}? Your transfers to and from it are removed, which returns ${money(s.inCents - s.outCents)} to your main account here.` }}><SavingsForm account={s} /></EditSheet>
    )}>
      <div className="grid gap-x-10 gap-y-8 md:grid-cols-3">
        <section aria-label={`In ${s.name}`}>
          <DotNumber value={money(s.balanceCents)} className="h-11" />
          <p className="mt-3 text-soft">in this account now</p>
          <dl className="mt-6 grid gap-2">
            {([["Opening balance", s.startCents], ["Moved in", s.inCents], ["Taken out", s.outCents], ...(s.earnedCents ? [["Salary paid in", s.earnedCents]] as const : []), ...(s.correctedCents ? [["Corrections", s.correctedCents]] as const : [])] as const)
              .map(([name, cents]) => <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className="font-semibold">{money(cents)}</dd></div>)}
          </dl>
          {(s.monthInCents > 0 || s.monthOutCents > 0) && <p className="small mt-4 text-soft">In {monthName(m.today)}, {money(s.monthInCents)} moved in and {money(s.monthOutCents)} was taken out.</p>}
        </section>
        <section aria-label={`Move money, ${s.name}`}>
          <h3 className="mb-2 font-medium">Move money</h3>
          <TransferForm savings={m.savings.map(({ id, name }) => ({ id, name }))} first={s.id} today={m.today} since={m.openedOn} className="grid gap-3">
            {due && <p className="small text-soft">{due.name} needs {money(due.cents)} {due.next < m.today ? "now, it’s late" : `by ${shortDay(due.next)}`}.</p>}
          </TransferForm>
        </section>
        <section aria-label="Latest transfers">
          <h3 className="mb-2 font-medium">Latest transfers</h3>
          {moves.length === 0 ? <p className="text-soft">None yet. Moving money isn’t spending, and it isn’t income.</p> : (
            <ul className="divide-y divide-line">
              {moves.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-1.5">
                  <div className="min-w-0 flex-1"><p className="font-medium">{m.transferText(t)}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
                  <span className="font-semibold">{money(Math.abs(t.delta_cents))}</span>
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

export default async function Page() {
  const m = await loadMoney("/bills");
  const { money, moneyRound } = m;
  const { bills, today, nextPayday, safe } = m;
  const add = <Sheet title="Add a bill" trigger={<><Plus aria-hidden size={18} />Add a bill</>}><BillForm m={m} /></Sheet>;
  const addSavings = <Sheet title="Add a savings account" className="button button-quiet" trigger={<><Plus aria-hidden size={18} />Add a savings account</>}><SavingsForm /></Sheet>;
  const byThen = m.pay.cadence === "irregular" ? "this week" : "before payday";
  // The next due date follows from the latest payment, so only that one can be undone.
  const canUndo = (t: { bill_id: string | null; due_on: string | null }) => !t.bill_id || !bills.some((b) => b.id === t.bill_id && b.lastDue !== t.due_on);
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
  // Savings kept for a bill count towards it, so only the rest has to be in the main account.
  const needCents = -m.expected(nextPayday).filter((c) => !c.debt).reduce((n, c) => n + c.cents, 0);
  const last = line.at(-1)!, enough = m.balanceCents >= needCents;
  const cost = subscriptionCost(bills.map((b) => ({ cents: b.shareCents, cadence: b.cadence })));
  const heldOf = bills.reduce((n, b) => n + Math.max(b.cents, b.heldCents), 0), inSavings = bills.reduce((n, b) => n + b.heldCents, 0) - safe.billsCents;

  return (
    <>
      <PageHead today={today}
        title={beforeCents ? `${money(beforeCents)} of bills ${byThen}.` : `No bills ${byThen}.`}
        remark={enough ? (beforeCents ? "You have enough." : "Nothing to worry about.") : `You’re ${money(needCents - m.balanceCents)} short.`}
        facts={next && [<>{next.name} is next, <b>{dayLabel(next.next, today)}</b></>, <><b>{money(safe.billsCents)}</b> set aside</>, <>{m.pay.cadence === "irregular" ? "A new week" : "Payday"} in <b>{plural(safe.days, "day")}</b></>]}
        action={<div className="flex flex-wrap gap-2">{add}{addSavings}</div>}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Set aside" icon={WalletCards} tone="midnight" className="min-h-72">
          <Water level={heldOf ? (safe.billsCents / heldOf) * 0.7 : 0} />
          <DotNumber value={moneyRound(safe.billsCents)} className="h-11 self-start" />
          <p className="mt-3">held back in your main account</p>
          {inSavings > 0 && <p className="mt-1 text-soft">{money(inSavings)} more is in savings</p>}
          <p className="small mt-auto pt-8">Each payday adds a share, so every bill is covered by the last payday before it’s due.</p>
        </Card>
        {next && (
          <Card title={next.name} icon={CalendarClock} tone="umber" badge={<Badge>{next.next < today ? "Late" : dayLabel(next.next, today)}</Badge>}>
            <DotNumber value={money(next.cents)} className="h-11 self-start" />
            <p className="mb-6 mt-3 text-soft">{every[next.cadence]}{next.totalCents !== null && `, ${next.paysAll ? `your share is ${money(next.shareCents)}` : `your share of ${money(next.totalCents)}`}`}</p>
            <div className="mt-auto grid gap-3">
              <p className="flex justify-between"><span>Set aside</span><span className="font-semibold">{money(Math.min(next.heldCents, next.cents))}</span></p>
              <Bar value={next.heldCents} of={next.cents} color="var(--coin)" label={`Set aside for ${next.name}`} />
              <ActionForm action={payBill} hidden={{ id: next.id, due: next.next }} className="mt-3 grid gap-2" submit="Mark paid" />
            </div>
          </Card>
        )}
        <Card title="Bank after bills" icon={ChartLine} tone="burgundy" className="lg:col-span-2" badge={<Badge good={last.cents >= 0}>{last.cents >= 0 ? "Enough" : "Not enough yet"}</Badge>}>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={moneyRound(last.cents)} className="h-11" /><p className="text-soft">in 4 weeks,<br />from {money(m.balanceCents)} today</p></div>
          <LineChart ahead={line} steps mark={{ point: last, text: `${shortDay(last.day)}, ${money(last.cents)}` }} label={`After four weeks of bills the bank balance would be ${money(last.cents)}, before any pay.`} from="Today" to={shortDay(until)} />
          <p className="small mt-2 text-soft">Bills only. Your pay and spending aren’t included.</p>
        </Card>
        {m.savings.map((s) => <SavingsCard key={s.id} account={s} m={m} />)}
        <Card title="All bills" icon={ReceiptText} className="lg:col-span-2" badge={<Badge>{plural(bills.length, "bill")}</Badge>}>
          {bills.length === 0 && <Empty title="No bills left." action={add}>Add one to start setting money aside again.</Empty>}
          <div className="grid gap-6">
            {([[m.pay.cadence === "irregular" ? "This week" : "Before payday", before], [m.pay.cadence === "irregular" ? "Later" : "After payday", after]] as const).filter(([, list]) => list.length).map(([title, list]) => (
              <div key={title}>
                <h3 className="flex justify-between border-b border-line pb-2 font-medium text-soft"><span>{title}</span><span className="text-ink">{money(list.reduce((n, b) => n + b.cents, 0))}</span></h3>
                <ul>
                  {list.map((b) => (
                    <li key={b.id} className="flex items-center gap-2 py-1.5">
                      <ItemIcon icon={b.icon} color={b.color} />
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{b.name}</p><p className={`small ${b.next < today ? "font-semibold text-alert" : "text-soft"}`}>{b.next < today ? `Late, due ${shortDay(b.next)}` : dayLabel(b.next, today)}{b.totalCents !== null && (b.paysAll ? `, your share ${money(b.shareCents)}` : `, share of ${money(b.totalCents)}`)}</p></div>
                      <span className="font-semibold">{money(b.cents)}</span>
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
          <DotNumber value={moneyRound(cost.monthCents)} className="h-11 self-start" />
          <p className="mb-6 mt-3 text-soft">a month, or {moneyRound(cost.yearCents)} a year</p>
          <Split money={money} label="Monthly cost of each bill" parts={[...bills].map((b) => ({ name: b.name, cents: subscriptionCost([{ cents: b.shareCents, cadence: b.cadence }]).monthCents, color: `var(--${b.color})` })).filter((b) => b.cents > 0).sort((a, b) => b.cents - a.cents)} />
        </Card>
        <Card title="Paid" icon={CalendarCheck} tone="moss" className="self-start">
          {paid.length === 0 ? <Empty title="Nothing paid yet.">Tick a bill when it leaves your bank. You can undo it here.</Empty> : (
            <ul className="divide-y divide-line">
              {paid.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{money(-t.delta_cents)}{t.total_cents !== null && ` of ${money(t.total_cents)}`}, {dayLabel(t.occurred_on, today)}</p></div>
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
