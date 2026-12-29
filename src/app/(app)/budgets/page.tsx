import { Plus } from "lucide-react";
import Link from "next/link";
import { saveBudget } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, Left, LineChart } from "@/components/charts";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { LiveNumber } from "@/components/live";
import { Marks } from "@/components/marks";
import { Amount, EditSheet, IconPicker, RaiseLimit, Stepper } from "@/components/money-fields";
import { MoveMoney } from "@/components/move-money";
import { PageHead } from "@/components/page-head";
import { ShowMore } from "@/components/show-more";
import { Water } from "@/components/water";
import { addDays, addMonths, daysBetween, monthStart } from "@/lib/money/dates";
import { tightest } from "@/lib/money/figures";
import { amountText, monthName, percent, plural, shortDay, weekdayShort } from "@/lib/money/format";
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
  const tight = tightest(budgets);
  // What each day left can take, today included. A year is shared out by the month.
  const monthsGone = Number(today.slice(5, 7)), goneNow = yearly ? monthsGone : p.gone, allOf = yearly ? 12 : p.days, toGo = allOf - goneNow + 1, eachCents = Math.floor(Math.max(0, leftCents) / toGo);
  const three = budgets.length > 1;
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
        action={add}
      />
      {choose}
      <div className="board">
        {limited.length > 0 && (
          <>
            <Card title={yearly ? "Each month" : "Each day"} tone="umber" className="lg:col-span-4" foot={yearly ? "Each square is a month. The bright ones are left." : "Each square is a day. The bright ones are left."}>
              <LiveNumber value={moneyRound(eachCents)} className="h-14 self-start" />
              <p className="mt-3">{leftCents > 0 ? `a ${yearly ? "month" : "day"} keeps you inside your limits` : "nothing left until it starts again"}</p>
              <p className="mb-6 mt-1 text-soft">{plural(toGo, yearly ? "month" : "day")} to go, {yearly ? "this one" : "today"} included</p>
              <div className="mt-auto"><Left gone={goneNow} all={allOf} columns={yearly ? 6 : 8} label={`${plural(toGo, yearly ? "month" : "day")} of ${allOf} left`} /></div>
            </Card>
            <Card title="Your pace" className="lg:col-span-8" badge={<Badge good={spare >= 0}>{money(Math.abs(spare))} {spare >= 0 ? "to spare" : "over"}</Badge>} foot={<>The thin line is an even pace to {money(limitCents)}. By today that’s {money(p.planOn(today))}.</>}>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><LiveNumber value={moneyRound(p.endCents)} className="h-10" /><p className="text-soft">spent by {shortDay(last)}<br />if you keep this pace</p></div>
              <LineChart past={running} ahead={ahead} plan={axis.map((day) => ({ day, cents: p.planOn(day) }))} mark={{ point: running.at(-1)!, text: `Today ${money(spentCents)}` }}
                say={(at) => `${at.day === today ? "Today" : `${weekdayShort(at.day)} ${shortDay(at.day)}`}, ${at.day > today ? "about " : ""}${moneyRound(at.cents)}, even pace ${moneyRound(p.planOn(at.day))}`}
                label={`You’ve spent ${money(spentCents)}. An even pace would be ${money(p.planOn(today))} by today.`} from={shortDay(start)} to={shortDay(last)} />
            </Card>
          </>
        )}
        <Card className="lg:col-span-12" title={yearly ? "Yearly budgets" : "Monthly budgets"} badge={<Badge>{money(usualCents)} a {per}</Badge>}>
          <ul className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
            {budgets.map((b) => {
              const over = !b.noLimit && b.spentCents > b.limitCents, name = <><span className="block truncate font-medium">{b.name}</span><span className={`small block ${over ? "font-semibold text-alert" : "text-soft"}`}>{b.noLimit ? `${money(b.spentCents)} spent, no limit set` : over ? `${money(b.spentCents - b.limitCents)} over` : `${money(b.limitCents - b.spentCents)} left`}{b.limitCents !== b.usualCents && `, with ${money(Math.abs(b.limitCents - b.usualCents))} moved ${b.limitCents > b.usualCents ? "in" : "out"}`}</span></>;
              return (
                <li key={b.id} className="border-t border-line py-3.5">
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
        {tight && (
          <Card title="Tightest budget" tone="midnight" className={`min-h-72 ${three ? "lg:col-span-4" : "lg:col-span-6"}`} badge={<Badge>{percent(tight.spentCents, tight.limitCents)}% used</Badge>}>
            <Water level={tight.spentCents / tight.limitCents} />
            <span aria-hidden className="absolute inset-x-0 -z-10 border-t-2 border-dashed border-soft" style={{ bottom: `${percent(p.gone, p.days)}%` }} />
            <LiveNumber value={moneyRound(Math.abs(tight.limitCents - tight.spentCents))} className="h-12 self-start" />
            <p className="mt-3">{tight.spentCents > tight.limitCents ? "over on" : "left for"} {tight.name.toLowerCase()}, of {money(tight.limitCents)}</p>
            <p className="mb-6 mt-1 text-soft">The dashed line is how much of the {per} has gone, {percent(p.gone, p.days)}%.</p>
            <div className="mt-auto justify-self-start"><RaiseLimit id={tight.id} name={tight.name} cents={tight.usualCents} step={yearly ? 5000 : 1000} /></div>
          </Card>
        )}
        {three && (
          <Card title="Move money" className="later lg:col-span-4">
            <MoveMoney key={`${per}${budgets.map((b) => b.limitCents).join()}`} per={per} budgets={budgets.map((b) => ({ id: b.id, name: b.name, freeCents: Math.max(0, b.limitCents - b.spentCents) }))} />
          </Card>
        )}
        <Card title="Your pay" className={`later ${three ? "lg:col-span-4" : "lg:col-span-6"}`} badge={pay > 0 && <Badge good={free >= 0}>{free >= 0 ? `${moneyRound(free)} free` : `${money(-free)} too much`}</Badge>}
          foot={pay > 0 ? received.full ? `Each mark is 1% of ${monthName(received.month)}’s pay, next to what one month asks for.` : "Each mark is 1% of your pay so far. It’s a fairer picture after a full month." : undefined}>
          {pay > 0 ? (
            <Marks whole={pay} label={`What a month asks for, next to the ${money(pay)} you received. ${free >= 0 ? `${money(free)} is free.` : `It is ${money(-free)} more.`}`}
              parts={[{ name: "Bills", cents: bills, color: "var(--burgundy)" }, { name: "Budgets", cents: limits, color: "var(--champagne)" }, { name: "Goals", cents: goals, color: "var(--moss)" }, { name: "Debts", cents: debts, color: "var(--midnight)" }].filter((x) => x.cents > 0).concat(free > 0 ? [{ name: "Free", cents: free, color: "var(--ink)" }] : []).map((x) => ({ ...x, text: moneyRound(x.cents) }))} />
          ) : <Empty title="No pay recorded yet." action={<Link href="/accounts" className="button button-quiet">Add your salary</Link>}>Once some arrives, you’ll see how a month shares it out.</Empty>}
        </Card>
        <ShowMore>{three ? "Show moving money and your pay" : "Show your pay"}</ShowMore>
      </div>
    </>
  );
}
