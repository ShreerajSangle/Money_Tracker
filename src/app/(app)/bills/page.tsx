import { CalendarCheck, CalendarClock, ChartLine, Plus, ReceiptText, Repeat, Undo2, WalletCards } from "lucide-react";
import { payBill, saveBill } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, dayLabel, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, PayTick, RemoveMovement, Select } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays } from "@/lib/money/dates";
import { amountText, euro, euroRound, percent, plural, shortDay } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney, type Money } from "@/lib/money/load";
import { duesBefore, forecast } from "@/lib/money/plan";

export const metadata = { title: "Bills" };
type Bill = Money["bills"][number];
const every = { weekly: "each week", monthly: "each month", yearly: "each year" };

function BillForm({ bill, today }: { bill?: Bill; today: string }) {
  return (
    <ActionForm action={saveBill} hidden={{ id: bill?.id ?? "" }} submit={bill ? "Save" : "Add bill"}>
      <Field label="Name" name="name" defaultValue={bill?.name} maxLength={60} placeholder="Internet" autoComplete="off" required />
      <Amount label="Amount" name="amount" defaultValue={bill && amountText(bill.cents)} placeholder="40" required />
      <Select label="How often" name="cadence" defaultValue={bill?.cadence ?? "monthly"} options={[["monthly", "Every month"], ["weekly", "Every week"], ["yearly", "Every year"]]} />
      <Field label="Next due" name="due" type="date" defaultValue={bill?.next} min={bill && bill.next < today ? bill.next : today} required />
      <IconPicker value={bill?.icon ?? "receipt"} />
    </ActionForm>
  );
}

export default async function Page() {
  const m = await loadMoney("/bills");
  const { bills, today, nextPayday, safe } = m;
  const add = <Sheet title="Add a bill" trigger={<><Plus aria-hidden size={18} />Add a bill</>}><BillForm today={today} /></Sheet>;
  // The next due date follows from the latest payment, so only that one can be undone.
  const canUndo = (t: { bill_id: string | null; due_on: string | null }) => !t.bill_id || bills.some((b) => b.id === t.bill_id && b.lastDue === t.due_on);
  const paid = m.recent.filter((t) => t.kind === "bill").slice(0, 6);
  if (bills.length === 0 && paid.length === 0) {
    return (
      <>
        <PageHead title="No bills yet." remark="Add them once." />
        <Card title="Your first bill" icon={ReceiptText} className="max-w-xl"><Empty title="Phone, music, internet, rent." action={add}>We split each one over your paydays, so the money is already there when it’s due.</Empty></Card>
      </>
    );
  }

  const before = bills.filter((b) => b.next < nextPayday), after = bills.filter((b) => b.next >= nextPayday);
  const beforeCents = before.reduce((n, b) => n + b.cents, 0), next = bills[0];
  const until = addDays(today, 28);
  const line = forecast(m.balanceCents, today, until, bills.flatMap((b) => duesBefore(b, addDays(until, 1)).map((day) => ({ day, cents: -b.cents }))));
  const last = line.at(-1)!, enough = m.balanceCents >= beforeCents;
  const cost = subscriptionCost(bills), monthPay = Math.round((m.settings.typical_pay_cents * 52) / 12);
  const heldOf = bills.reduce((n, b) => n + Math.max(b.cents, b.heldCents), 0);

  return (
    <>
      <PageHead
        title={beforeCents ? `${euro(beforeCents)} of bills before payday.` : "No bills before payday."}
        remark={enough ? (beforeCents ? "You have enough." : "Nothing to worry about.") : `You’re ${euro(beforeCents - m.balanceCents)} short.`}
        facts={next && [<>{next.name} is next, <b>{dayLabel(next.next, today)}</b></>, <><b>{euro(safe.billsCents)}</b> set aside</>, <>Payday in <b>{plural(safe.days, "day")}</b></>]}
        action={add}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Set aside" icon={WalletCards} tone="midnight" className="min-h-72">
          <Water level={heldOf ? (safe.billsCents / heldOf) * 0.7 : 0} />
          <DotNumber value={euroRound(safe.billsCents)} className="h-11 self-start" />
          <p className="mt-3">held back for bills</p>
          <p className="small mt-auto pt-8">Each payday adds a share, so every bill is covered by the last payday before it’s due.</p>
        </Card>
        {next && (
          <Card title={next.name} icon={CalendarClock} tone="umber" badge={<Badge>{next.next < today ? "Late" : dayLabel(next.next, today)}</Badge>}>
            <DotNumber value={euro(next.cents)} className="h-11 self-start" />
            <p className="mb-6 mt-3 text-soft">{every[next.cadence]}</p>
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
        <Card title="All bills" icon={ReceiptText} className="lg:col-span-2" badge={<Badge>{plural(bills.length, "bill")}</Badge>}>
          {bills.length === 0 && <Empty title="No bills left." action={add}>Add one to start setting money aside again.</Empty>}
          <div className="grid gap-6">
            {([["Before payday", before], ["After payday", after]] as const).filter(([, list]) => list.length).map(([title, list]) => (
              <div key={title}>
                <h3 className="flex justify-between border-b border-line pb-2 font-medium text-soft"><span>{title}</span><span className="text-ink">{euro(list.reduce((n, b) => n + b.cents, 0))}</span></h3>
                <ul>
                  {list.map((b) => (
                    <li key={b.id} className="flex items-center gap-2 py-1.5">
                      <ItemIcon icon={b.icon} color={b.color} />
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{b.name}</p><p className={`small ${b.next < today ? "font-semibold text-alert" : "text-soft"}`}>{b.next < today ? `Late, due ${shortDay(b.next)}` : dayLabel(b.next, today)}</p></div>
                      <span className="font-semibold">{euro(b.cents)}</span>
                      <EditSheet title="Edit bill" name={b.name} remove={{ table: "bills", id: b.id, ask: `Delete ${b.name}? Payments you’ve already made stay in your history.` }}><BillForm bill={b} today={today} /></EditSheet>
                      <PayTick kind="bill" id={b.id} due={b.next} name={b.name} cents={b.cents} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
        <Card title="What they cost" icon={Repeat} badge={monthPay > 0 && <Badge>{percent(cost.monthCents, monthPay)}% of pay</Badge>}>
          <DotNumber value={euroRound(cost.monthCents)} className="h-11 self-start" />
          <p className="mb-6 mt-3 text-soft">a month, or {euroRound(cost.yearCents)} a year</p>
          <Split label="Monthly cost of each bill" parts={[...bills].map((b) => ({ name: b.name, cents: subscriptionCost([b]).monthCents, color: `var(--${b.color})` })).sort((a, b) => b.cents - a.cents)} />
        </Card>
        <Card title="Paid" icon={CalendarCheck} tone="moss" className="self-start">
          {paid.length === 0 ? <Empty title="Nothing paid yet.">Tick a bill when it leaves your bank. You can undo it here.</Empty> : (
            <ul className="divide-y divide-line">
              {paid.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{euro(-t.delta_cents)}, {dayLabel(t.occurred_on, today)}</p></div>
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
