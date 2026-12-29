import { Check, Plus, Undo2 } from "lucide-react";
import { saveBill } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { LineChart } from "@/components/charts";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { LiveNumber } from "@/components/live";
import { Marks } from "@/components/marks";
import { EditSheet, IconPicker, PayTick, RemoveMovement, Select, SharedAmount } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { ShowMore } from "@/components/show-more";
import { addDays, addMonths } from "@/lib/money/dates";
import { amountText, dayLabel, monthName, percent, plural, shortDay, weekdayShort } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney, type Money } from "@/lib/money/load";
import { duesBefore, forecast } from "@/lib/money/plan";

export const metadata = { title: "Bills" };
type Bill = Money["bills"][number];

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

export default async function Page() {
  const m = await loadMoney("/bills");
  const { money, moneyRound } = m;
  const { bills, today, nextPayday, safe } = m;
  const add = <Sheet title="Add a bill" trigger={<><Plus aria-hidden size={18} />Add a bill</>}><BillForm m={m} /></Sheet>;
  const byThen = m.pay.cadence === "irregular" ? "this week" : "before payday";
  // The next due date follows from the latest payment, so only that one can be undone.
  const canUndo = (t: { bill_id: string | null; due_on: string | null }) => !t.bill_id || !bills.some((b) => b.id === t.bill_id && b.lastDue !== t.due_on);
  const paid = m.recent.filter((t) => t.kind === "bill").slice(0, 6);
  if (bills.length === 0 && paid.length === 0) {
    return (
      <>
        <PlanTabs here="/bills" />
        <PageHead today={today} title="No bills yet." remark="Add them once." />
        <Card title="Your first bill" className="max-w-xl"><Empty title="Phone, music, internet, rent." action={add}>We split each one over your paydays, so the money is already there when it’s due.</Empty></Card>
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
  // This month's bills: the ones already paid, then every one still due before it ends.
  const paidNow = m.recent.filter((t) => t.kind === "bill" && t.occurred_on >= m.month), dueNow = bills.flatMap((b) => duesBefore(b, addMonths(m.month, 1)).map((day) => ({ id: b.id, day, name: b.name })));
  const ofMonth = paidNow.length + dueNow.length, week = Array.from({ length: 7 }, (_, i) => addDays(today, i)), fixed = m.pay.cadence !== "irregular";
  const monthly = bills.map((b) => ({ name: b.name, cents: subscriptionCost([{ cents: b.shareCents, cadence: b.cadence }]).monthCents, color: `var(--${b.color})` })).filter((b) => b.cents > 0).sort((a, b) => b.cents - a.cents);
  const payCents = m.received.full ? m.received.cents : 0;
  const inSavings = bills.reduce((n, b) => n + b.heldCents, 0) - safe.billsCents;

  return (
    <>
      <PlanTabs here="/bills" />
      <PageHead today={today}
        title={beforeCents ? `${money(beforeCents)} of bills ${byThen}.` : `No bills ${byThen}.`}
        remark={enough ? (beforeCents ? "You have enough." : "Nothing to worry about.") : `You’re ${money(needCents - m.balanceCents)} short.`}
        facts={next && [<>{next.name} is next, <b>{dayLabel(next.next, today)}</b></>, <><b>{money(safe.billsCents)}</b> set aside</>, <>{m.pay.cadence === "irregular" ? "A new week" : "Payday"} in <b>{plural(safe.days, "day")}</b></>]}
        action={add}
      />
      <div className="board">
        <Card title="Next bill" tone="midnight" className="lg:col-span-4" badge={next && <Badge>{next.next < today ? "Late" : dayLabel(next.next, today)}</Badge>}>
          {next ? (
            <>
              <LiveNumber value={moneyRound(next.cents)} className="h-12 self-start" />
              <p className="mt-3 truncate">for {next.name}</p>
              <ol aria-label="The next seven days" className="my-6 grid grid-cols-7 gap-1 text-center">
                {week.map((day) => { const due = bills.filter((b) => b.next === day || (day === today && b.next < today)); return (
                  <li key={day} className={`grid min-w-0 justify-items-center rounded-xl py-2 ${due.length ? "bg-solid text-on-solid" : "bg-well"}`}><span className={`small ${due.length ? "" : "text-soft"}`}>{weekdayShort(day)}</span><span className="font-semibold">{Number(day.slice(8))}</span><span className="sr-only">{due.length ? `, ${due.map((b) => b.name).join(" and ")}` : ", nothing due"}</span></li>
                ); })}
              </ol>
              <div className="mt-auto"><PayTick kind="bill" id={next.id} due={next.next} name={next.name} cents={next.cents} words="Mark paid" /></div>
            </>
          ) : <Empty title="No bills left.">The next one you add shows up here.</Empty>}
        </Card>
        <Card title="Bills paid" className="lg:col-span-4" foot={ofMonth ? "One block for each bill due this month." : undefined}>
          {ofMonth ? (
            <>
              <LiveNumber value={`${paidNow.length}/${ofMonth}`} className="h-12 self-start" />
              <p className="mb-6 mt-3 text-soft">{dueNow.length ? `${plural(dueNow.length, "bill")} to go in ${monthName(today)}` : `All of ${monthName(today)} is paid`}</p>
              <ul className="mt-auto grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5">
                {paidNow.map((t) => <li key={t.id} className="flex min-w-0 items-center gap-1 rounded-xl bg-solid px-2 py-2 text-on-solid"><Check aria-hidden size={13} strokeWidth={3} className="shrink-0" /><span className="small truncate">{t.label}</span><span className="sr-only">, paid</span></li>)}
                {dueNow.map((b) => <li key={`${b.id}${b.day}`} className="min-w-0 rounded-xl bg-well px-2 py-2"><span className="small block truncate">{b.name}</span><span className="sr-only">, due {shortDay(b.day)}</span></li>)}
              </ul>
            </>
          ) : <Empty title={`Nothing due in ${monthName(today)}.`}>Bills you pay this month are counted here.</Empty>}
        </Card>
        <Card title="Every month" className="later lg:col-span-4" badge={cost.monthCents > 0 && <Badge>{moneyRound(cost.yearCents)} a year</Badge>} foot={cost.monthCents ? payCents ? `Each mark is 1% of ${monthName(m.received.month)}’s pay. Bills take ${percent(cost.monthCents, payCents)}%.` : "Each mark is 1% of what your bills cost. After a full month of pay, it shows their share of it." : undefined}>
          {cost.monthCents ? <>
            <LiveNumber value={moneyRound(cost.monthCents)} className="mb-6 h-12 self-start" />
            <Marks whole={payCents || cost.monthCents} label={`Your bills cost ${money(cost.monthCents)} a month.`} parts={[...monthly.slice(0, 5), ...(monthly.length > 5 ? [{ name: "Others", cents: monthly.slice(5).reduce((n, b) => n + b.cents, 0), color: "var(--ink-soft)" }] : [])].map((b) => ({ ...b, text: moneyRound(b.cents) }))} />
          </> : <Empty title="Nothing that repeats.">Bills that come every week, month or year are added up here.</Empty>}
        </Card>
        <Card title="All bills" className="lg:col-span-12" badge={<Badge>{plural(bills.length, "bill")}</Badge>}>
          {bills.length === 0 && <Empty title="No bills left." action={add}>Add one to start setting money aside again.</Empty>}
          {inSavings > 0 && <p className="mb-4 text-soft">{money(inSavings)} more is in savings, so it isn’t held back twice.</p>}
          <div className={`grid grid-cols-1 gap-x-12 gap-y-6 ${before.length && after.length ? "lg:grid-cols-2" : ""}`}>
            {([[m.pay.cadence === "irregular" ? "This week" : "Before payday", before], [m.pay.cadence === "irregular" ? "Later" : "After payday", after]] as const).filter(([, list]) => list.length).map(([title, list]) => (
              <div key={title}>
                <h3 className="flex justify-between border-b border-line pb-2 font-medium text-soft"><span>{title}</span><span className="amount text-ink">{money(list.reduce((n, b) => n + b.cents, 0))}</span></h3>
                <ul>
                  {list.map((b) => (
                    <li key={b.id} className="flex items-center gap-x-2 py-1.5 max-[24rem]:[&>:first-child]:hidden">
                      <ItemIcon icon={b.icon} color={b.color} />
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{b.name}</p><p className={`small ${b.next < today ? "font-semibold text-alert" : "text-soft"}`}>{b.next < today ? `Late, due ${shortDay(b.next)}` : dayLabel(b.next, today)}{b.totalCents !== null && (b.paysAll ? `, your share ${money(b.shareCents)}` : `, share of ${money(b.totalCents)}`)}</p></div>
                      <span className="amount font-semibold">{money(b.cents)}</span>
                      <EditSheet title="Edit bill" name={b.name} remove={{ table: "bills", id: b.id, ask: `Delete ${b.name}? Payments you’ve already made stay in your history.` }}><BillForm bill={b} m={m} /></EditSheet>
                      <PayTick kind="bill" id={b.id} due={b.next} name={b.name} cents={b.cents} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Bank after bills" className="later lg:col-span-8" badge={<Badge good={last.cents >= 0}>{last.cents >= 0 ? "Enough" : "Not enough yet"}</Badge>}
          foot={<>Bills only, so your spending isn’t in it.{fixed && m.settings.typical_pay_cents > 0 && ` Payday on ${shortDay(nextPayday)} usually adds ${money(m.settings.typical_pay_cents)}.`}</>}>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><LiveNumber value={moneyRound(last.cents)} className="h-10" /><p className="text-soft">in 4 weeks,<br />from {money(m.balanceCents)} today</p></div>
          <LineChart ahead={line} steps mark={{ point: last, text: `${shortDay(last.day)}, ${money(last.cents)}` }} say={(p) => { const due = p.day > today ? bills.filter((b) => duesBefore(b, addDays(p.day, 1)).includes(p.day)).map((b) => b.name) : []; return `${p.day === today ? "Today" : `${weekdayShort(p.day)} ${shortDay(p.day)}`}, ${moneyRound(p.cents)}${due.length ? ` after ${due[0]}${due.length > 1 ? ` and ${due.length - 1} more` : ""}` : ""}`; }}
            label={`After four weeks of bills the bank balance would be ${money(last.cents)}, before any pay.`} from="Today" to={shortDay(until)} />
        </Card>
        <Card title="Paid" className="lg:col-span-4">
          {paid.length === 0 ? <Empty title="Nothing paid yet.">Tick a bill when it leaves your bank. You can undo it here.</Empty> : (
            <ul className="divide-y divide-line">
              {paid.map((t) => (
                <li key={t.id} className="flex min-h-14 items-center gap-3 py-1.5">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{money(-t.delta_cents)}{t.total_cents !== null && ` of ${money(t.total_cents)}`}, {dayLabel(t.occurred_on, today)}</p></div>
                  {canUndo(t) && <RemoveMovement id={t.id} label={`Undo paying ${t.label}`}><Undo2 aria-hidden size={18} /></RemoveMovement>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <ShowMore>Show costs and what’s left after</ShowMore>
      </div>
    </>
  );
}
