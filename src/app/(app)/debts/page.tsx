import { Plus, Undo2 } from "lucide-react";
import { payDebt, saveDebt } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { PayMore } from "@/components/bit-more";
import { Badge, Card, Empty, Fold } from "@/components/card";
import { Bar, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, PayTick, RemoveMovement, Select } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { addDays, addMonths } from "@/lib/money/dates";
import { amountText, dayLabel, monthYear, percent, shortDay } from "@/lib/money/format";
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
  const down = days.map((day) => ({ day, cents: ending.reduce((n, d) => { let made = 0; while (made < d.plan!.payments && gone(d, made + 1) <= day && day !== today) made++; return n + d.plan!.balances[made]; }, 0) }));

  return (
    <>
      <PlanTabs here="/debts" />
      <PageHead today={today}
        title={owed ? `${money(owed)} left to pay off.` : "All paid off."} remark={first ? (stuck.length ? `${stuck[0].name} isn’t shrinking.` : `${first.name} goes first.`) : "Well done."}
        facts={[...(last && !stuck.length ? [<>Debt free by <b>{monthYear(last.end!)}</b></>] : []), ...(interest ? [<>About <b>{moneyRound(interest)}</b> of interest to come</>] : [])]} action={add}
      />
      <div className="screen">
        <Card title="All debts" badge={<Badge>{percent(paidOff, borrowed)}% paid off</Badge>}>
          <ul className="divide-y divide-line">
            {all.map((d) => (
              <li key={d.id} className="py-4 first:pt-0">
                <div className="flex items-center gap-2">
                  <ItemIcon icon={d.icon} color={d.color} />
                  <div className="ml-1 min-w-0 flex-1"><p className="truncate font-medium">{d.name}</p><p className="small text-soft">{d.owedCents ? <>{money(d.owedCents)} left, {money(d.cents)} {d.next < today ? "was due" : "due"} {shortDay(d.next)}{d.end && `, gone ${monthYear(d.end)}`}</> : "Paid off"}</p></div>
                  <EditSheet title="Edit debt" name={d.name} remove={{ table: "debts", id: d.id, ask: `Delete ${d.name}? Payments you’ve already made stay in your history.` }}><DebtForm debt={d} today={today} /></EditSheet>
                  {d.owedCents > 0 && <PayTick kind="debt" id={d.id} due={d.next} name={d.name} cents={d.cents} />}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <div className="min-w-32 flex-1"><Bar value={d.borrowedCents - d.owedCents} of={d.borrowedCents} color={`var(--${d.color})`} label={`${d.name} paid off`} /></div>
                  {d.owedCents > 0 && <Sheet title={`Pay extra on ${d.name}`} label={`Pay extra on ${d.name}`} trigger="Pay extra" className="chip small"><ActionForm action={payDebt} hidden={{ id: d.id }} submit="Record payment"><Amount label="Extra payment" name="amount" placeholder="40" required hint="On top of the planned one, which stays due." /></ActionForm></Sheet>}
                </div>
              </li>
            ))}
          </ul>
          {history.length > 0 && (
            <div className="mt-4">
              <h3 className="small border-b border-line pb-1.5 font-medium text-soft">Latest payments</h3>
              <ul className="divide-y divide-line">{history.map((t) => <li key={t.id} className="flex min-h-11 items-center gap-3"><span className="min-w-0 flex-1 truncate">{t.label}, {dayLabel(t.occurred_on, today)}</span><span className="amount font-semibold">{money(-t.delta_cents)}</span>{canUndo(t) && <RemoveMovement id={t.id} label={`Undo paying ${t.label}`}><Undo2 aria-hidden size={18} /></RemoveMovement>}</li>)}</ul>
            </div>
          )}
        </Card>
        <div className="stack">
          <Card title="Down to zero" badge={last && <Badge good>{monthYear(last.end!)}</Badge>}>
            {last ? (
              <>
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={String(last.plan!.payments)} className="h-10" /><p className="text-soft">{last.plan!.payments === 1 ? "payment" : "payments"} until<br />{last.name} is gone</p></div>
                <LineChart ahead={down} mark={{ point: down[0], text: `Today ${money(down[0].cents)}` }} label={`What you owe falls from ${money(down[0].cents)} to nothing by ${monthYear(last.end!)}.`} from="Today" to={monthYear(last.end!)} />
                {stuck.length > 0 && <p className="mt-3 font-medium text-alert">{stuck.map((d) => d.name).join(" and ")} left out: the payment doesn’t cover the interest.</p>}
              </>
            ) : <Empty title={owed ? "At this rate it won’t shrink." : "Nothing left to pay."}>{owed && "The payment doesn’t cover the interest. Try a bigger one with the slider below."}</Empty>}
          </Card>
          {open.length > 0 && (
            <div className="card card-plain">
              <Fold title="Pay a bit more" hint="See what it would save you">
                <div className="flex flex-col pt-4"><PayMore debts={open.map(({ id, name, owedCents, paymentCents, rate, cadence, next }) => ({ id, name, owedCents, paymentCents, rate, cadence, next }))} /></div>
              </Fold>
            </div>
          )}
          {interest > 0 && (
            <div className="card card-plain">
              <Fold title="Interest to come" hint={`About ${moneyRound(interest)}`}>
                <div className="pt-4">
                  <Split money={money} label="Estimated interest on each debt" parts={ending.map((d) => ({ name: d.name, cents: d.plan!.interestCents, color: `var(--${d.color})` }))} />
                  <p className="small mt-3 text-soft">An estimate. Interest isn’t added to what you owe here, so update it from your statement now and then.</p>
                </div>
              </Fold>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
