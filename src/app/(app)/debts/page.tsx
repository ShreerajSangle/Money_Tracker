import { Plus, Undo2 } from "lucide-react";
import { payAllDebts, payDebt, saveDebt } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { PayMore } from "@/components/bit-more";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, LineChart } from "@/components/charts";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { LiveNumber } from "@/components/live";
import { Amount, EditSheet, IconPicker, PayTick, RemoveMovement, Select, Stepper } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { RingList } from "@/components/ring";
import { ShowMore } from "@/components/show-more";
import { Water } from "@/components/water";
import { addDays, addMonths } from "@/lib/money/dates";
import { amountText, dayLabel, monthYear, percent, plural, shortDay } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";
import { payOff } from "@/lib/money/plan";

export const metadata = { title: "Debts" };
type Debt = Money["debts"][number];

function DebtForm({ debt, today }: { debt?: Debt; today: string }) {
  return (
    <ActionForm action={saveDebt} hidden={{ id: debt?.id ?? "" }} submit={debt ? "Save" : "Add debt"}>
      <Field label="Name" name="name" defaultValue={debt?.name} maxLength={60} placeholder="Credit card" autoComplete="off" required />
      <div className="grid grid-cols-2 gap-3">
        <Amount label="Owed now" name="owed" defaultValue={debt && amountText(debt.owedCents)} placeholder="1240" required />
        <Amount label="Borrowed in all" name="borrowed" defaultValue={debt && amountText(debt.borrowedCents)} placeholder="2000" required />
      </div>
      <Field label="Interest a year, %" name="rate" defaultValue={debt ? String(debt.rate) : "0"} inputMode="decimal" autoComplete="off" maxLength={6} required hint="From your agreement or statement. Use 0 if there isn’t any." />
      <div className="grid grid-cols-2 gap-3">
        <Amount label="Each payment" name="payment" defaultValue={debt && amountText(debt.paymentCents)} placeholder="90" required />
        <Select label="How often" name="cadence" defaultValue={debt?.cadence ?? "monthly"} options={[["monthly", "Every month"], ["weekly", "Every week"]]} />
      </div>
      <Field label="Next payment" name="due" type="date" defaultValue={debt?.next} min={debt && debt.next < today ? debt.next : today} required />
      <IconPicker value={debt?.icon ?? "credit-card"} />
    </ActionForm>
  );
}

export default async function Page() {
  const m = await loadMoney("/debts");
  const { money, moneyRound } = m;
  const { debts, today } = m;
  const add = <Sheet title="Add a debt" trigger={<><Plus aria-hidden size={18} />Add a debt</>}><DebtForm today={today} /></Sheet>;
  if (debts.length === 0) {
    return (
      <>
        <PlanTabs here="/debts" />
        <PageHead today={today} title="No debts here." remark="Long may it last." />
        <Card title="Paying something off?" className="max-w-xl"><Empty title="A card, a loan, a sofa on instalments." action={add}>Add it to see the day it’s gone, and what a bit extra would save you.</Empty></Card>
      </>
    );
  }

  const gone = (d: Debt, payments: number) => (d.cadence === "weekly" ? addDays(d.next, 7 * (payments - 1)) : addMonths(d.next, payments - 1));
  const all = debts.map((d) => { const plan = payOff(d.owedCents, d.paymentCents, d.rate, d.cadence); return { ...d, plan, end: plan && plan.payments > 0 ? gone(d, plan.payments) : null }; });
  const open = all.filter((d) => d.owedCents > 0), stuck = open.filter((d) => !d.plan);
  const owed = open.reduce((n, d) => n + d.owedCents, 0), borrowed = debts.reduce((n, d) => n + d.borrowedCents, 0), paidOff = Math.max(0, borrowed - owed);
  const ending = open.filter((d) => d.end).sort((a, b) => a.end!.localeCompare(b.end!));
  const first = ending[0] ?? open[0], last = ending.at(-1);
  const interest = ending.reduce((n, d) => n + d.plan!.interestCents, 0);
  // Extra payments can always be undone. Of the planned ones, only the latest.
  const canUndo = (t: { debt_id: string | null; due_on: string | null }) => !t.due_on || !t.debt_id || debts.some((d) => d.id === t.debt_id && d.lastDue === t.due_on);
  const history = m.recent.filter((t) => t.kind === "debt").slice(0, 4);

  // One point a month (or more, for long loans), adding up what each debt would still be.
  const months = last ? Math.max(1, (Number(last.end!.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(last.end!.slice(5, 7)) - Number(today.slice(5, 7))) : 0;
  const every = Math.max(1, Math.ceil(months / 60));
  const days = [today, ...Array.from({ length: Math.floor(months / every) }, (_, i) => addMonths(today, (i + 1) * every)).filter((d) => !last || d < last.end!), ...(last ? [last.end!] : [])];
  const owedOn = (day: string) => ending.reduce((n, d) => { let made = 0; while (made < d.plan!.payments && gone(d, made + 1) <= day && day !== today) made++; return n + d.plan!.balances[made]; }, 0);
  const down = days.map((day) => ({ day, cents: owedOn(day) }));
  // Each payment left on the one that finishes first. A long one shows its first two dozen.
  const lefts = first?.plan ? Array.from({ length: Math.min(24, first.plan.payments) }, (_, i) => gone(first, i + 1)) : [];
  const payable = open.filter((d) => d.cents > 0), allCents = payable.reduce((n, d) => n + d.cents, 0);

  return (
    <>
      <PlanTabs here="/debts" />
      <PageHead today={today}
        title={owed ? `${money(owed)} left to pay off.` : "All paid off."} remark={first ? (stuck.length ? `${stuck[0].name} isn’t shrinking.` : `${first.name} goes first.`) : "Well done."}
        facts={[...(last && !stuck.length ? [<>Debt free by <b>{monthYear(last.end!)}</b></>] : []), ...(interest ? [<>About <b>{moneyRound(interest)}</b> of interest to come</>] : [])]} action={add}
      />
      <div className="board">
        <Card title="Paid off so far" tone="midnight" className="min-h-72 lg:col-span-4" badge={<Badge>{percent(paidOff, borrowed)}%</Badge>} foot="The water is what you still owe. It drains as you pay.">
          <Water level={borrowed ? owed / borrowed : 0} bubbles={false} />
          <LiveNumber value={moneyRound(paidOff)} className="h-14 self-start" />
          <p className="mt-3">of {money(borrowed)} borrowed</p>
          <p className="mb-6 mt-1 text-soft">{owed ? `${money(owed)} to go` : "All of it"}</p>
        </Card>
        <Card title="Down to zero" className="lg:col-span-8" badge={last && <Badge good>{monthYear(last.end!)}</Badge>} foot={last ? "A dot marks the day each debt is gone." : undefined}>
          {last ? (
            <>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><LiveNumber value={String(last.plan!.payments)} className="h-10" /><p className="text-soft">{last.plan!.payments === 1 ? "payment" : "payments"} until<br />{last.name} is gone</p></div>
              <LineChart ahead={down} mark={{ point: down[0], text: `Today ${money(down[0].cents)}` }} say={(p) => { const done = ending.filter((d) => d.end === p.day).map((d) => d.name); return `${p.day === today ? "Today" : `${shortDay(p.day)} ${p.day.slice(0, 4)}`}, ${done.length ? `${done.join(" and ")} gone, ` : ""}${moneyRound(p.cents)} left`; }}
                stops={ending.map((d) => ({ key: d.id, point: { day: d.end!, cents: owedOn(d.end!) }, node: <span className="block size-4 rounded-full border-2 border-raised" style={{ background: `var(--${d.color})` }} /> }))}
                label={`What you owe falls from ${money(down[0].cents)} to nothing by ${monthYear(last.end!)}.${ending.length > 1 ? ` ${ending.map((d) => `${d.name} is gone in ${monthYear(d.end!)}`).join(". ")}.` : ""}`} from="Today" to={monthYear(last.end!)} />
              {stuck.length > 0 && <p className="mt-3 font-medium text-alert">{stuck.map((d) => d.name).join(" and ")} left out: the payment doesn’t cover the interest.</p>}
            </>
          ) : <Empty title={owed ? "At this rate it won’t shrink." : "Nothing left to pay."}>{owed && "The payment doesn’t cover the interest. Try a bigger one with the slider below."}</Empty>}
        </Card>
        <Card title="All debts" className="lg:col-span-12" badge={payable.length > 1 && <ActionForm action={payAllDebts} hidden={{ agreed: payable.map((d) => `${d.id} ${d.next} ${d.cents}`).join() }} key={allCents} ask={`Record the next payment on ${plural(payable.length, "debt")}, ${money(allCents)} in all? It leaves your main account here.`} yes="Pay all" className="grid gap-1" submit={`Pay all now, ${money(allCents)}`} buttonClass="button button-quiet" />}>
          {/* One debt leaves room for its payments beside it. */}
          <div className={all.length === 1 ? "grid grid-cols-1 gap-x-12 lg:grid-cols-2" : ""}>
          <ul className={`grid grid-cols-1 content-start gap-x-12 ${all.length > 1 ? "lg:grid-cols-2" : ""}`}>
            {all.map((d) => (
              <li key={d.id} className="border-t border-line py-4">
                <div className="flex items-center gap-2">
                  <ItemIcon icon={d.icon} color={d.color} />
                  <div className="ml-1 min-w-0 flex-1"><p className="truncate font-medium">{d.name}</p><p className="small text-soft">{d.owedCents ? <>{money(d.owedCents)} left, {money(d.cents)} {d.next < today ? "was due" : "due"} {shortDay(d.next)}{d.end && `, gone ${monthYear(d.end)}`}</> : "Paid off"}</p></div>
                  <EditSheet title="Edit debt" name={d.name} remove={{ table: "debts", id: d.id, ask: `Delete ${d.name}? Payments you’ve already made stay in your history.` }}><DebtForm debt={d} today={today} /></EditSheet>
                  {d.owedCents > 0 && <PayTick kind="debt" id={d.id} due={d.next} name={d.name} cents={d.cents} />}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <div className="min-w-32 flex-1"><Bar value={d.borrowedCents - d.owedCents} of={d.borrowedCents} color={`var(--${d.color})`} label={`${d.name} paid off`} /></div>
                  {d.owedCents > 0 && <div className="flex items-center"><Stepper table="debts" id={d.id} name={d.name} cents={d.paymentCents} per="payment" least={500} /><span className="small text-soft">each time</span></div>}
                  {d.owedCents > 0 && <Sheet title={`Pay extra on ${d.name}`} label={`Pay extra on ${d.name}`} trigger="Pay extra" className="chip small"><ActionForm action={payDebt} hidden={{ id: d.id }} submit="Record payment"><Amount label="Extra payment" name="amount" placeholder="40" required hint="On top of the planned one, which stays due." /></ActionForm></Sheet>}
                </div>
              </li>
            ))}
          </ul>
          {history.length > 0 && (
            <div className={all.length === 1 ? "max-lg:mt-4" : "mt-4"}>
              <h3 className="small border-b border-line pb-1.5 font-medium text-soft">Latest payments</h3>
              <ul className="divide-y divide-line">{history.map((t) => <li key={t.id} className="flex min-h-11 items-center gap-3"><span className="min-w-0 flex-1 truncate">{t.label}, {dayLabel(t.occurred_on, today)}</span><span className="amount font-semibold">{money(-t.delta_cents)}</span>{canUndo(t) && <RemoveMovement id={t.id} label={`Undo paying ${t.label}`}><Undo2 aria-hidden size={18} /></RemoveMovement>}</li>)}</ul>
            </div>
          )}
          </div>
        </Card>
        {open.length > 0 && (
          <Card title="Pay a bit more" className="lg:col-span-4"><PayMore debts={open.map(({ id, name, owedCents, paymentCents, rate, cadence, next }) => ({ id, name, owedCents, paymentCents, rate, cadence, next }))} /></Card>
        )}
        {first?.plan && (
          <Card title="First to finish" className="later lg:col-span-4" badge={<Badge>{plural(first.plan.payments, "payment")}</Badge>} foot={first.plan.payments > lefts.length ? `And ${first.plan.payments - lefts.length} more after these.` : "One block for each payment left."}>
            <p className="mb-5 text-lg font-medium leading-snug">{first.name} is gone in {monthYear(first.end!)}.</p>
            <ol className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-1.5">{lefts.map((day, i) => <li key={day} className={`small rounded-xl px-1 py-2 text-center ${i ? "bg-well" : "bg-solid font-semibold text-on-solid"}`}>{shortDay(day)}</li>)}</ol>
          </Card>
        )}
        {open.length > 0 && (
          <Card title="Interest to come" className="later lg:col-span-4" badge={interest > 0 && <Badge>{percent(interest, owed)}% of what’s owed</Badge>} foot={interest > 0 ? "An estimate. Interest isn’t added to what you owe here, so update it from your statement now and then." : undefined}>
            {interest > 0 ? <RingList className="my-auto" big={moneyRound(interest)} small="of interest" label={`About ${money(interest)} of interest to come.`} rows={ending.filter((d) => d.plan!.interestCents > 0).map((d) => ({ id: d.id, name: d.name, cents: d.plan!.interestCents, color: `var(--${d.color})`, text: money(d.plan!.interestCents) }))} />
              : <Empty title={stuck.length ? "It keeps growing." : "None at all."}>{stuck.length ? "A bigger payment would let us work out where it ends." : "Every payment goes straight off what you owe."}</Empty>}
          </Card>
        )}
        {open.length > 0 && <ShowMore>Show what finishes first and interest</ShowMore>}
      </div>
    </>
  );
}
