import { CalendarClock, ChartLine, ChartPie, Plus, ReceiptText, ShieldCheck, Target, Wallet } from "lucide-react";
import Link from "next/link";
import { confirmPay, moveToGoal } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, dayLabel, LineChart, Ring } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { ItemIcon } from "@/components/icons";
import { AddPay, Amount, PayTick, QuickAdd, SavingsPart } from "@/components/money-fields";
import { Field } from "@/components/forms";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays, paydaysBetween, type Day } from "@/lib/money/dates";
import { amountText, euro, euroRound, longDay, plural, shortDay, weekdayName } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";
import { forecast, history } from "@/lib/money/plan";

export const metadata = { title: "Overview" };

/** Bills, debt payments and typical pay expected before `until`. */
function changesBefore(m: Money, until: Day) {
  const paydays = m.pay.cadence === "irregular" ? [] : paydaysBetween(m.nextPayday, until, m.pay).filter((day) => !m.answered.has(day));
  return [...m.expected(until), ...paydays.map((day) => ({ day, cents: m.settings.typical_pay_cents }))];
}

function remark(m: Money) {
  if (m.unanswered.length) return "Did your pay arrive?";
  if (m.safe.cause) return `${m.safe.cause[0].toUpperCase()}${m.safe.cause.slice(1)} is what doesn’t fit.`;
  const tight = m.monthly.filter((b) => b.limitCents > 0 && b.spentCents >= b.limitCents * 0.8).sort((a, b) => b.spentCents / b.limitCents - a.spentCents / a.limitCents)[0];
  return tight ? `Go easy on ${tight.name.toLowerCase()}.` : "You’re on track.";
}

export default async function Page({ searchParams }: PageProps<"/">) {
  const [m, { view }] = await Promise.all([loadMoney("/"), searchParams]);
  const { safe, today } = m;
  const month = view === "month";
  const until = addDays(today, month ? 28 : safe.days);
  const from = [month ? addDays(today, -14) : m.week, m.openedOn].sort().at(-1)!;
  const past = history(m.balanceCents, from > today ? today : from, today, m.recent.filter((t) => t.kind !== "opening").map((t) => ({ day: t.occurred_on, cents: t.delta_cents })));
  const ahead = forecast(m.balanceCents, today, until, changesBefore(m, addDays(until, 1)));
  const lowest = ahead.slice(1).reduce((a, b) => (b.cents < a.cents ? b : a));
  const coming = [
    ...m.bills.map((b) => ({ ...b, kind: "bill" as const })),
    ...m.debts.filter((d) => d.cents > 0).map((d) => ({ ...d, kind: "debt" as const })),
  ].sort((a, b) => a.next.localeCompare(b.next));
  const before = coming.filter((c) => c.next < m.nextPayday), after = coming.filter((c) => c.next >= m.nextPayday).slice(0, Math.max(2, 7 - before.length));
  const latest = m.recent.filter((t) => t.kind !== "opening" && t.kind !== "adjustment").slice(0, 5);
  const byId = new Map([...m.budgets, ...m.bills, ...m.goals, ...m.debts].map((x) => [x.id, x]));
  const used = safe.safeCents + m.spentCents;
  const monthSpent = m.monthly.reduce((n, b) => n + b.spentCents, 0), monthLimit = m.monthly.reduce((n, b) => n + b.limitCents, 0);
  // Without a fixed payday, plans run to the end of the week.
  const fixed = m.pay.cadence !== "irregular", weeklyPay = m.pay.cadence === "weekly";
  const savings = m.savings.map(({ id, name }) => ({ id, name }));

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1.2fr_1fr_0.85fr]">
      <div className="contents xl:grid xl:gap-5">
        <div className="order-1">
          <PageHead today={today}
            title={safe.missingCents ? `You’re ${euro(safe.missingCents)} short.` : `You can spend ${euroRound(safe.perDayCents)} a day.`}
            remark={remark(m)}
            facts={[<>{fixed ? "Payday" : "A new week"} in <b>{plural(safe.days, "day")}</b></>]}
          />
          {m.unanswered.length > 0 ? (
            <Card title={`Pay for ${longDay(m.unanswered[0])}`} icon={Wallet}>
              <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0] }} key={m.unanswered[0]} className="grid gap-3" submit="Add my pay">
                <Amount label="What you received" name="amount" defaultValue={m.settings.typical_pay_cents ? amountText(m.settings.typical_pay_cents) : undefined} hint="It only counts once you add it here." />
                <Field label="Day it arrived" name="day" type="date" defaultValue={m.unanswered[0]} min={m.openedOn} max={today} required />
                <SavingsPart savings={savings} />
              </ActionForm>
              <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0], amount: "0", none: "1" }} key={`no-${m.unanswered[0]}`} className="mt-2 grid gap-2" submit={weeklyPay ? "No pay that week" : "No pay this time"} buttonClass="button button-quiet" />
            </Card>
          ) : (
            <div className="max-md:hidden"><QuickAdd choices={m.budgets} today={today} since={m.openedOn} lastPeople={m.lastPeople} compact />
              <Sheet title="Add pay" className="button button-quiet mt-3 w-full" trigger={<><Wallet aria-hidden size={18} />Add pay</>}><AddPay savings={savings} today={today} since={m.openedOn} /></Sheet>
            </div>
          )}
        </div>
        <Card title="Money in the bank" icon={ChartLine} tone="burgundy" className="order-5"
          badge={(
            <nav aria-label="How far to look" className="flex gap-1">
              <Link href="/" scroll={false} className="chip small" aria-current={!month}>{weeklyPay || !fixed ? "This week" : "To payday"}</Link>
              <Link href="/?view=month" scroll={false} className="chip small" aria-current={month}>4 weeks</Link>
            </nav>
          )}>
          <DotNumber value={euroRound(m.balanceCents)} className="h-11 self-start" />
          <LineChart past={past} ahead={ahead} mark={{ point: lowest, text: `Lowest ${euro(lowest.cents)}, ${shortDay(lowest.day)}` }}
            label={`The bank balance is ${euro(m.balanceCents)} today. The lowest point ahead is ${euro(lowest.cents)} on ${shortDay(lowest.day)}.`}
            from={dayLabel(past[0].day, today)} to={shortDay(until)} />
          <p className="small mt-3 text-soft">Dotted is what’s ahead: bills, debt payments and your typical pay. Everyday spending isn’t included.</p>
        </Card>
        <Card title="Goals" icon={Target} tone="umber" className="order-6" badge={m.goals.length > 0 && <Badge>{safe.goalsCents ? `${euro(safe.goalsCents)} to save this week` : "Saved for this week"}</Badge>}>
          {m.goals.length === 0 ? (
            <Empty title="No goals yet." action={<Link href="/goals" className="button">Add a goal</Link>}>Name something you’re saving for and we’ll set a little aside each week.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {m.goals.slice(0, 3).map((g) => {
                const left = g.targetCents - g.savedCents, put = Math.min(g.stillToFundCents || 2000, Math.max(0, left));
                return (
                  <li key={g.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold">{g.name}</span><span className="text-soft">{euro(g.savedCents)} of {euro(g.targetCents)}</span></p>
                      <div className="mt-2"><Bar value={g.savedCents} of={g.targetCents} label={g.name} /></div>
                    </div>
                    {put > 0 ? <ActionForm action={moveToGoal} hidden={{ id: g.id, amount: amountText(put) }} className="grid gap-1" buttonClass="button button-quiet" buttonLabel={`Save ${euro(put)} for ${g.name}`} submit={<><Plus aria-hidden size={16} />{euro(put)}</>} /> : <Badge good>Reached</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className="contents xl:grid xl:gap-5">
        <Card title="Safe to spend" icon={ShieldCheck} tone="midnight" className="order-2 min-h-96" badge={<Badge good={!safe.missingCents}>{safe.missingCents ? "Short" : "On track"}</Badge>}>
          <Water level={used ? (safe.safeCents / used) * 0.78 : 0} coins={safe.safeCents < 1_000_00} />
          <DotNumber value={euroRound(safe.safeCents)} className="h-16 self-start max-sm:h-14" />
          <p className="mt-3 text-soft">until {fixed ? "payday, " : ""}{weekdayName(m.nextPayday)} {shortDay(m.nextPayday)}</p>
          <p className="mt-1 text-soft">{m.spentCents ? `${euro(m.spentCents)} spent since ${weekdayName(m.week)}` : `Nothing spent since ${weekdayName(m.week)}`}</p>
          <dl className="mt-auto grid gap-1.5 pt-10">
            {([["In the bank", m.balanceCents], ["Set aside for bills", -safe.billsCents], [weeklyPay || !fixed ? "For goals this week" : "For goals", -safe.goalsCents], ["For debts", -safe.debtsCents], ["Cushion", -m.settings.cushion_cents]] as const)
              .filter(([, cents], i) => i === 0 || cents !== 0)
              .map(([name, cents]) => <div key={name} className="flex justify-between gap-4"><dt>{name}</dt><dd className="font-semibold">{euro(cents)}</dd></div>)}
          </dl>
        </Card>
        <Card title="This month’s budgets" icon={ChartPie} className="order-4" badge={m.monthly.length > 0 && <Badge>{monthSpent > monthLimit ? `${euro(monthSpent - monthLimit)} over` : `${euro(monthLimit - monthSpent)} left`}</Badge>}>
          {m.monthly.length === 0 ? (
            <Empty title="No monthly budgets yet." action={<Link href="/budgets" className="button">Add a budget</Link>}>A monthly limit for food, fun or anything else shows you where the money goes.</Empty>
          ) : (
            <>
              <Ring parts={m.monthly.map((b) => ({ name: b.name, cents: b.spentCents, color: `var(--${b.color})` }))} of={monthLimit}>
                <p className="text-3xl font-semibold tracking-tight">{euroRound(monthSpent)}</p>
                <p className="text-soft">of {euro(monthLimit)}</p>
              </Ring>
              <ul className="mt-6 grid gap-4">
                {m.monthly.map((b) => (
                  <li key={b.id} className="flex items-center gap-3">
                    <ItemIcon icon={b.icon} color={b.color} />
                    <div className="min-w-0 flex-1">
                      <p className="mb-2 flex justify-between gap-3"><span className="truncate font-medium">{b.name}</span><span className="whitespace-nowrap"><b className={`font-semibold ${b.spentCents > b.limitCents ? "text-alert" : ""}`}>{euro(b.spentCents)}</b> <span className="text-soft">of {euro(b.limitCents)}</span></span></p>
                      <Bar value={b.spentCents} of={b.limitCents} color={`var(--${b.color})`} label={b.name} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <div className="contents xl:grid xl:gap-5">
        <Card title="Coming up" icon={CalendarClock} className="order-3" badge={before.length > 0 && <Badge>{euro(before.reduce((n, c) => n + c.cents, 0))} {fixed ? "before payday" : "this week"}</Badge>}>
          {coming.length === 0 ? (
            <Empty title="No bills yet." action={<Link href="/bills" className="button">Add a bill</Link>}>Add your subscriptions once. We’ll set a bit aside as you’re paid so they never come as a surprise.</Empty>
          ) : (
            <ul>
              {before.map((c) => <Coming key={c.id} item={c} today={today} />)}
              <li className="my-2 flex justify-between rounded-full bg-good px-4 py-2 font-semibold text-on-good"><span>{fixed ? "Payday" : "Next week"}, {dayLabel(m.nextPayday, today)}</span>{fixed && m.settings.typical_pay_cents > 0 && <span>about {euro(m.settings.typical_pay_cents)}</span>}</li>
              {after.map((c) => <Coming key={c.id} item={c} today={today} />)}
            </ul>
          )}
        </Card>
        <Card title="Latest" icon={ReceiptText} tone="moss" className="order-7" badge={latest.length > 0 && <Link href="/spending" className="chip small">View all</Link>}>
          {latest.length === 0 ? <Empty title="Nothing recorded yet.">Your first coffee, bus fare or shop will show up here.</Empty> : (
            <ul className="divide-y divide-line">
              {latest.map((t) => {
                const item = byId.get(t.category_id ?? t.bill_id ?? t.goal_id ?? t.debt_id ?? "");
                return (
                  <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <ItemIcon icon={item?.icon} color={item?.color} />
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{item && item.name !== t.label ? item.name : { bill: "Bill", goal: "Goal", debt: "Debt", income: "Money in", savings: t.delta_cents < 0 ? "Moved to savings" : "Back from savings", lent: "Paid for others", repaid: "Paid back to you" }[t.kind as string] ?? "No budget"}</p></div>
                    <div className="text-right"><p className="font-semibold">{t.delta_cents > 0 ? "+" : ""}{euro(t.kind === "adjustment" ? t.delta_cents : Math.abs(t.delta_cents))}</p><p className="small text-soft">{dayLabel(t.occurred_on, today)}</p></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Coming({ item, today }: { item: { id: string; kind: "bill" | "debt"; name: string; next: Day; cents: number }; today: Day }) {
  const late = item.next < today;
  return (
    <li className="flex items-center gap-3 border-b border-line py-1 last:border-0">
      <span className={`small w-16 shrink-0 ${late ? "font-semibold text-alert" : "text-soft"}`}>{late ? `Late, ${shortDay(item.next)}` : dayLabel(item.next, today)}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
      <span className="font-semibold">{euro(item.cents)}</span>
      <PayTick kind={item.kind} id={item.id} due={item.next} name={item.name} cents={item.cents} />
    </li>
  );
}
