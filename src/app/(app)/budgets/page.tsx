import { ArrowLeftRight, Plus } from "lucide-react";
import Link from "next/link";
import { saveBudget } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty, Fold } from "@/components/card";
import { Bar, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, Stepper } from "@/components/money-fields";
import { MoveMoney } from "@/components/move-money";
import { PageHead } from "@/components/page-head";
import { addDays, addMonths, daysBetween, monthStart } from "@/lib/money/dates";
import { amountText, monthName, percent, plural, shortDay } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney, type Period } from "@/lib/money/load";
import { pace, type Cadence } from "@/lib/money/plan";

export const metadata = { title: "Budgets" };

function BudgetForm({ budget, period }: { budget?: { id: string; name: string; usualCents: number; icon: string }; period: Period }) {
  return (
    <ActionForm action={saveBudget} hidden={{ id: budget?.id ?? "" }} submit={budget ? "Save" : "Add budget"}>
      <Field label="Name" name="name" defaultValue={budget?.name} maxLength={40} placeholder="Groceries" autoComplete="off" required />
      <fieldset>
        <legend className="mb-1.5 font-medium">Budget by</legend>
        <div className="flex gap-1.5">
          {([["monthly", "Month"], ["yearly", "Year"]] as const).map(([value, text]) => <label key={value} className="chip"><input type="radio" name="period" value={value} defaultChecked={value === period} className="sr-only" />{text}</label>)}
        </div>
      </fieldset>
      <Amount label="Limit" name="amount" defaultValue={budget && amountText(budget.usualCents)} placeholder="300" required />
      <IconPicker value={budget?.icon ?? "bag"} />
    </ActionForm>
  );
}

export default async function Page({ searchParams }: PageProps<"/budgets">) {
  const [m, { view }] = await Promise.all([loadMoney("/budgets"), searchParams]);
  const { money, moneyRound } = m;
  const { today } = m, yearly = view === "year", per = yearly ? "year" : "month", period: Period = yearly ? "yearly" : "monthly";
  const budgets = m.budgets.filter((b) => b.period === period);
  const add = <Sheet title="Add a budget" trigger={<><Plus aria-hidden size={18} />Add a budget</>}><BudgetForm period={period} /></Sheet>;
  if (m.budgets.length === 0) {
    return (
      <>
        <PageHead today={today} title="No budgets yet." remark="Start with one." />
        <Card title="Your first budget" className="max-w-xl"><Empty title="Pick something you spend on every month." action={add}>Groceries is a good first one. Set a limit by the month or the year and see how much is left as you go.</Empty></Card>
      </>
    );
  }
  const choose = (
    <nav aria-label="Monthly or yearly budgets" className="mb-5 flex flex-wrap gap-1.5">
      <Link href="/budgets" scroll={false} className="chip" aria-current={!yearly}>Monthly budget</Link>
      <Link href="/budgets?view=year" scroll={false} className="chip" aria-current={yearly}>Yearly budget</Link>
    </nav>
  );
  if (budgets.length === 0) {
    return (
      <>
        <PageHead today={today} title={`No ${period} budgets yet.`} remark={yearly ? "For the once-in-a-while things." : "For the everyday things."} />
        {choose}
        <Card title={`Your first ${period} budget`} className="max-w-xl">
          <Empty title={yearly ? "Travel, gifts, car repairs." : "Food, groceries, transport."} action={add}>{yearly ? "Some costs don’t come every month. Give them one limit for the whole year." : "Set a limit for the month and see how much is left as you go."}</Empty>
        </Card>
      </>
    );
  }

  // A budget without a limit is listed below, but has nothing to be on track with.
  const limited = budgets.filter((b) => !b.noLimit);
  // Money in no budget doesn't count against any, so it is left out here.
  const limitCents = limited.reduce((n, b) => n + b.limitCents, 0), spentCents = limited.reduce((n, b) => n + b.spentCents, 0), leftCents = limitCents - spentCents;
  const start = yearly ? m.year : m.month, end = addMonths(start, yearly ? 12 : 1), last = addDays(end, -1);
  const p = pace({ limitCents, spentCents, start, end, today, openedOn: m.openedOn });
  const mine = new Set(limited.map((b) => b.id));
  // A month is drawn by the day. A year is drawn by the month, with today added.
  const axis = yearly ? [...new Set([start, ...Array.from({ length: 12 }, (_, i) => addDays(addMonths(start, i + 1), -1)), today])].sort() : Array.from({ length: p.days }, (_, i) => addDays(start, i));
  const spentBy = (day: string) => (yearly
    ? day === start && day < today ? 0 : -m.months.filter((r) => r.kind === "spending" && mine.has(r.category_id ?? "") && r.month >= start && r.month <= monthStart(day)).reduce((n, r) => n + r.total_cents, 0)
    : m.thisMonth.filter((s) => mine.has(s.categoryId ?? "") && s.day <= day).reduce((n, s) => n + s.cents, 0));
  const running = axis.filter((day) => day <= today).map((day) => ({ day, cents: spentBy(day) }));
  const ahead = axis.filter((day) => day >= today).map((day) => ({ day, cents: Math.round(spentCents + ((p.endCents - spentCents) * daysBetween(today, day)) / Math.max(1, p.left)) }));
  const spare = limitCents - p.endCents;
  const tight = [...budgets].filter((b) => b.limitCents > 0).sort((a, b) => b.spentCents / b.limitCents - a.spentCents / a.limitCents)[0];
  const usualCents = budgets.reduce((n, b) => n + b.usualCents, 0);

  // What a month asks for, next to pay that really arrived.
  const aMonth = (list: { cents: number; cadence: Cadence }[]) => subscriptionCost(list).monthCents;
  const { received } = m, pay = received.cents;
  const bills = aMonth(m.bills.map((b) => ({ cents: b.shareCents, cadence: b.cadence }))), debts = aMonth(m.debts), goals = aMonth(m.goals.filter((g) => g.savedCents < g.targetCents).map((g) => ({ cents: g.weeklyCents, cadence: "weekly" as const })));
  const limits = m.budgets.reduce((n, b) => n + (b.period === "yearly" ? Math.round(b.usualCents / 12) : b.usualCents), 0);
  const free = pay - bills - debts - goals - limits;

  return (
    <>
      <PageHead today={today}
        title={leftCents >= 0 ? `${money(leftCents)} left this ${per}.` : `${money(-leftCents)} over this ${per}.`}
        remark={tight && tight.spentCents >= tight.limitCents * 0.8 ? `Go easy on ${tight.name.toLowerCase()}.` : "Plenty of room."}
        facts={[<><b>{percent(spentCents, limitCents)}%</b> used</>, <><b>{percent(p.gone, p.days)}%</b> of the {per} gone</>, <>Starts again in <b>{plural(p.left + 1, "day")}</b></>]}
        action={(
          <div className="flex flex-wrap gap-2">
            {add}
            {budgets.length > 1 && (
              <Sheet title="Move money between budgets" className="button button-quiet" trigger={<><ArrowLeftRight aria-hidden size={18} />Move money</>}>
                <MoveMoney key={`${per}${budgets.map((b) => b.limitCents).join()}`} per={per} budgets={budgets.map((b) => ({ id: b.id, name: b.name, freeCents: Math.max(0, b.limitCents - b.spentCents) }))} />
              </Sheet>
            )}
          </div>
        )}
      />
      {choose}
      <div className="screen">
        <Card title={yearly ? "Yearly budgets" : "Monthly budgets"} badge={<Badge>{money(usualCents)} a {per}</Badge>}>
          <ul className="divide-y divide-line">
            {budgets.map((b) => {
              const over = !b.noLimit && b.spentCents > b.limitCents, name = <><span className="block truncate font-medium">{b.name}</span><span className={`small block ${over ? "font-semibold text-alert" : "text-soft"}`}>{b.noLimit ? `${money(b.spentCents)} spent, no limit set` : over ? `${money(b.spentCents - b.limitCents)} over` : `${money(b.limitCents - b.spentCents)} left`}{b.limitCents !== b.usualCents && `, with ${money(Math.abs(b.limitCents - b.usualCents))} moved ${b.limitCents > b.usualCents ? "in" : "out"}`}</span></>;
              return (
                <li key={b.id} className="py-3 first:pt-0">
                  <div className="flex items-center gap-3">
                    <ItemIcon icon={b.icon} color={b.color} />
                    {/* Payments open by the month, so only a monthly budget leads to exactly what it counts. */}
                    {yearly ? <div className="min-w-0 flex-1">{name}</div> : <Link href={`/spending?view=month&budget=${b.id}`} className="row-link min-w-0 flex-1" style={{ marginBlock: "-0.5rem" }}>{name}</Link>}
                    <EditSheet title="Edit budget" name={b.name} remove={{ table: "categories", id: b.id, ask: `Delete the ${b.name} budget? Its payments stay, without a budget.` }}><BudgetForm budget={b} period={b.period} /></EditSheet>
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <div className="min-w-0 flex-1">{!b.noLimit && <><Bar value={b.spentCents} of={b.limitCents} color={`var(--${b.color})`} label={b.name} /><p className="small mt-1.5 text-soft">{money(b.spentCents)} of {money(b.limitCents)}</p></>}</div>
                    <Stepper table="categories" id={b.id} name={b.name} cents={b.usualCents} per={per} step={yearly ? 5000 : 1000} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <div className="stack">
          <Card title="Your pace" badge={<Badge good={spare >= 0}>{money(Math.abs(spare))} {spare >= 0 ? "to spare" : "over"}</Badge>}>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={moneyRound(p.endCents)} className="h-10" /><p className="text-soft">spent by {shortDay(last)}<br />if you keep this pace</p></div>
            <LineChart past={running} ahead={ahead} plan={axis.map((day) => ({ day, cents: p.planOn(day) }))} mark={{ point: running.at(-1)!, text: `Today ${money(spentCents)}` }}
              label={`You’ve spent ${money(spentCents)}. An even pace would be ${money(p.planOn(today))} by today.`} from={shortDay(start)} to={shortDay(last)} />
            <p className="small mt-2 text-soft">The thin line is an even pace to {money(limitCents)}. By today that’s {money(p.planOn(today))}.</p>
          </Card>
          <div className="card card-plain">
            <Fold title="What a month asks for" hint={pay > 0 ? `Next to ${monthName(received.month)}’s pay` : undefined}>
              <div className="pt-4">
                {pay > 0 ? (
                  <>
                    <Split money={money} label={`What a month asks for, next to the ${money(pay)} you received. ${free >= 0 ? `${money(free)} is free.` : `It is ${money(-free)} more.`}`}
                      parts={[{ name: "Bills", cents: bills, color: "var(--burgundy)", href: "/bills" }, { name: "Budgets", cents: limits, color: "var(--champagne)" }, { name: "Goals", cents: goals, color: "var(--moss)", href: "/goals" }, { name: "Debts", cents: debts, color: "var(--midnight)", href: "/debts" }, ...(free > 0 ? [{ name: "Free", cents: free, color: "var(--field-edge)" }] : [])]} />
                    {free < 0 && received.full && <p className="mt-4 font-medium text-alert">A month asks for {money(-free)} more than you received.</p>}
                    <p className="small mt-4 text-soft">{received.full ? "This is pay that really arrived, next to what one month asks for." : "This is your pay so far. It’s a fairer picture after a full month."}</p>
                  </>
                ) : <Empty title="No pay recorded yet." action={<Link href="/accounts" className="button button-quiet">Add your salary</Link>}>Once some arrives, you’ll see how a month shares it out.</Empty>}
              </div>
            </Fold>
          </div>
        </div>
      </div>
    </>
  );
}
