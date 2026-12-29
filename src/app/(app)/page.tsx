import { ArrowRight, Check, CalendarClock, ChartPie, ReceiptText, Target, Wallet } from "lucide-react";
import Link from "next/link";
import { confirmPay } from "@/app/actions/money";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Fold, More } from "@/components/card";
import { LineChart } from "@/components/charts";
import { Field } from "@/components/forms";
import { AddToGoal, GoalPicture } from "@/components/goal-picture";
import { Countdown, Facts, LiveNumber, type Fact } from "@/components/live";
import { Amount, PaidInto, QuickAdd, Stepper } from "@/components/money-fields";
import { comingUp, DueRow, filedUnder, MovementRow, NextDue } from "@/components/movement";
import { PageHead } from "@/components/page-head";
import { Ring, RingList } from "@/components/ring";
import { ShowMore } from "@/components/show-more";
import { Switch } from "@/components/switch";
import { Water } from "@/components/water";
import { requireMember } from "@/lib/access";
import { bankView } from "@/lib/money/bank";
import { addDays, paydaysBetween } from "@/lib/money/dates";
import { startOf, tightest } from "@/lib/money/figures";
import { amountText, dayLabel, longDay, percent, plural, shortDay, weekdayName, weekdayShort } from "@/lib/money/format";
import { linesOf, spansFor, whatChanged } from "@/lib/money/insights";
import { loadMoney, type Money } from "@/lib/money/load";
import type { Point } from "@/lib/money/plan";
import { toReview } from "@/lib/smart/review";

export const metadata = { title: "Overview" };

function remark(m: Money) {
  if (m.unanswered.length) return "Did your pay arrive?";
  if (m.safe.cause) return `${m.safe.cause[0].toUpperCase()}${m.safe.cause.slice(1)} is what doesn’t fit.`;
  const tight = tightest(m.monthly);
  return tight && tight.spentCents >= tight.limitCents * 0.8 ? `Go easy on ${tight.name.toLowerCase()}.` : "You’re on track.";
}

/** The main account across one stretch of days, with what was spent on each. */
function BankLine({ m, from, until }: { m: Money; from: string; until: string }) {
  const { money, moneyRound, today } = m, { past, ahead, spends, lowest } = bankView(m, from, until), spent = new Map(spends.map((s) => [s.day, s.cents]));
  const say = (p: Point) => `${p.day === today ? "Today" : `${weekdayShort(p.day)} ${shortDay(p.day)}`}, ${moneyRound(p.cents)}${spent.get(p.day) ? `, ${money(spent.get(p.day)!)} spent` : ""}`;
  return (
    <LineChart past={past} ahead={ahead} spends={spends} say={say} mark={{ point: lowest, text: `Lowest ${moneyRound(lowest.cents)}, ${shortDay(lowest.day)}` }}
      label={`Your main account holds ${money(m.balanceCents)} today. The lowest point ahead is ${money(lowest.cents)} on ${shortDay(lowest.day)}.`} from={dayLabel(past[0].day, today)} to={shortDay(until)} />
  );
}

/** Three questions, in order: am I on track, where did it go, and what comes next. */
export default async function Page() {
  const { db } = await requireMember("/");
  const [m, waiting] = await Promise.all([loadMoney("/"), toReview(db)]);
  const { money, moneyRound, safe, today, goals } = m;
  // Without a fixed payday, plans run to the end of the week.
  const fixed = m.pay.cadence !== "irregular", weeklyPay = m.pay.cadence === "weekly";
  const used = safe.safeCents + m.spentCents, usedShare = percent(m.spentCents, used);
  const payday = startOf(m.nextPayday, m.settings.time_zone), daysLeft = plural(safe.days, "day");

  const limited = m.monthly.filter((b) => !b.noLimit), limitCents = limited.reduce((n, b) => n + b.limitCents, 0), leftCents = limitCents - limited.reduce((n, b) => n + b.spentCents, 0);
  const shownBudgets = [...limited].sort((a, b) => b.spentCents - a.spentCents).slice(0, 5);
  const unfiled = m.thisMonth.filter((s) => !s.categoryId).reduce((n, s) => n + s.cents, 0);

  // This month so far, next to the same days of the last one.
  const span = spansFor(m.month, today), lines = linesOf(m.recent, new Set(m.budgets.map((b) => b.id)));
  const comparable = m.openedOn <= span.before.from && lines.some((l) => l.day >= span.before.from && l.day <= span.before.to);
  const changes = comparable ? whatChanged(lines, span.now, span.before).slice(0, 3) : [];
  const changed = (id: string | null) => (id === "bills" ? { name: "Bills", href: "/bills" } : { name: m.budgets.find((b) => b.id === id)?.name ?? "No budget", href: `/spending?view=month&budget=${id ?? "none"}` });

  const coming = comingUp(m), before = coming.filter((c) => c.next < m.nextPayday), [next, ...rest] = coming;
  const paidToday = m.recent.filter((t) => (t.kind === "bill" || t.kind === "debt") && t.occurred_on === today).slice(0, 2);
  const early = rest.filter((c) => c.next < m.nextPayday).slice(0, 2), later = rest.filter((c) => c.next >= m.nextPayday).slice(0, Math.max(1, 3 - early.length));
  const latest = m.recent.filter((t) => t.kind !== "opening" && t.kind !== "adjustment").slice(0, 3);
  // The goals that are closest come first, and finished ones last.
  const nearest = [...goals].sort((a, b) => Number(a.leftCents === 0) - Number(b.leftCents === 0) || a.leftCents - b.leftCents);
  const spentToday = m.thisWeek.filter((s) => s.day === today).reduce((n, s) => n + s.cents, 0), tight = tightest(m.budgets);

  const since = fixed ? paydaysBetween(addDays(today, -40), addDays(today, 1), m.pay).at(-1)! : m.week;

  const facts: Fact[] = [
    { name: fixed ? "Payday in" : "A new week in", text: daysLeft, to: payday, icon: <Wallet size={18} /> },
    ...(next ? [{ name: "Next bill", text: `${next.name}, ${next.next < today ? "late" : dayLabel(next.next, today)}`, icon: <CalendarClock size={18} /> }] : []),
    { name: "Spent today", text: money(spentToday), icon: <ReceiptText size={18} /> },
    ...(nearest[0]?.leftCents ? [{ name: "Nearest goal", text: `${nearest[0].name}, only ${money(nearest[0].leftCents)} away`, icon: <Target size={18} /> }] : []),
    ...(tight ? [{ name: "Tightest budget", text: tight.spentCents > tight.limitCents ? `${tight.name}, ${money(tight.spentCents - tight.limitCents)} over` : `${tight.name}, ${money(tight.limitCents - tight.spentCents)} left of ${money(tight.limitCents)}`, icon: <ChartPie size={18} /> }] : []),
  ];

  return (
    <>
      <PageHead today={today}
        title={safe.missingCents ? `You’re ${money(safe.missingCents)} short.` : `You can spend ${moneyRound(safe.perDayCents)} a day.`}
        remark={remark(m)}
        facts={[<>{fixed ? "Payday" : "A new week"} in <b>{daysLeft}</b></>, ...(waiting ? [<Link key="review" href="/spending#review" className="link font-medium text-ink">{plural(waiting, "entry", "entries")} to review</Link>] : [])]}
      />
      <div className="mb-5 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {m.unanswered.length > 0 ? (
          <Card title={`Pay for ${longDay(m.unanswered[0])}`} className="max-w-xl">
            <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0] }} key={m.unanswered[0]} className="grid gap-3" submit="Add my salary">
              <Amount label="What you received" name="amount" defaultValue={m.settings.typical_pay_cents ? amountText(m.settings.typical_pay_cents) : undefined} hint="It only counts once you add it here." />
              <Field label="Day it arrived" name="day" type="date" defaultValue={m.unanswered[0]} min={m.openedOn} max={today} required />
              <PaidInto savings={m.savings.map(({ id, name }) => ({ id, name }))} />
            </ActionForm>
            <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0], amount: "0", none: "1" }} key={`no-${m.unanswered[0]}`} className="mt-2 grid gap-2" submit={weeklyPay ? "No pay that week" : "No pay this time"} buttonClass="button button-quiet" />
          </Card>
        ) : <div className="max-w-2xl max-md:hidden"><QuickAdd choices={m.budgets.map(({ id, name, icon, color }) => ({ id, name, icon, color }))} today={today} since={m.openedOn} lastPeople={m.lastPeople} filed={filedUnder(m)} compact /></div>}
        <div className="lg:mt-[1.875rem]"><Facts facts={facts} /></div>
      </div>

      <div className="board">
        <Card title="Safe to spend" tone="midnight" className="min-h-80 lg:col-span-5" badge={<Badge good={!safe.missingCents}>{safe.missingCents ? "Short" : "On track"}</Badge>}>
          <Water level={used ? (safe.safeCents / used) * 0.72 : 0} />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <LiveNumber value={moneyRound(safe.safeCents)} className="h-16 max-sm:h-14" />
              <p className="mt-3">until {fixed ? "payday, " : ""}{weekdayName(m.nextPayday)} {shortDay(m.nextPayday)}</p>
              <p className="mt-1 text-soft">{m.spentCents ? `${money(m.spentCents)} spent since ${weekdayName(m.week)}` : `Nothing spent since ${weekdayName(m.week)}`}</p>
            </div>
            {used > 0 && <Ring parts={[{ id: "used", cents: Math.max(0, m.spentCents), color: "var(--ink)" }]} whole={used} label={`${usedShare}% used`} className="w-22 max-[22rem]:hidden" stroke={11}><b className="font-semibold leading-none">{usedShare}%</b><span className="small -mt-1.5 text-soft">used</span></Ring>}
          </div>
          <ul className="mt-auto grid grid-cols-2 gap-2 pt-6 sm:grid-cols-4">
            {([["Bank", m.balanceCents, "/accounts"], ["Bills", safe.billsCents, "/bills"], ["Goals", safe.goalsCents, "/goals"], ["Debts", safe.debtsCents, "/debts"]] as const).map(([name, cents, href]) => (
              <li key={name}><Link href={href} className="tile"><span className="small">{name}</span><span className="amount font-semibold">{moneyRound(cents)}</span></Link></li>
            ))}
          </ul>
          <Fold title="How this is worked out" className="pt-3">
            <dl className="grid gap-1.5 pt-1">
              {([["Main account", m.balanceCents], ["Set aside for bills", -safe.billsCents], [weeklyPay || !fixed ? "For goals this week" : "For goals", -safe.goalsCents], ["For debts", -safe.debtsCents], ["Cushion", -m.settings.cushion_cents]] as const)
                .filter(([, cents], i) => i === 0 || cents !== 0)
                .map(([name, cents]) => <div key={name} className="flex justify-between gap-4"><dt>{name}</dt><dd className="font-semibold">{money(cents)}</dd></div>)}
            </dl>
          </Fold>
        </Card>

        <Card title="Money in the bank" className="later lg:col-span-7" foot={<>Dotted is ahead: bills, debts and your usual pay. The bars are what you spent each day. <Link href="/accounts" className="link whitespace-nowrap font-medium text-ink">All accounts</Link></>}>
          <LiveNumber value={moneyRound(m.balanceCents)} className="h-10 self-start" />
          <div className="mt-4 flex flex-1 flex-col">
            <Switch label="How far to look" views={[
              { name: "Week", view: <BankLine m={m} from={m.week} until={addDays(m.week, 7)} /> },
              weeklyPay || !fixed ? { name: "4 weeks", view: <BankLine m={m} from={addDays(today, -14)} until={addDays(today, 28)} /> } : { name: "Pay period", view: <BankLine m={m} from={since} until={m.nextPayday} /> },
            ]} />
          </div>
        </Card>

        <Card title="Budgets" className="lg:col-span-7" badge={limited.length > 0 && <Badge>{leftCents < 0 ? `${money(-leftCents)} over` : `${money(leftCents)} left`}</Badge>}
          foot={unfiled > 0 ? <Link href="/spending?view=month&budget=none" className="link">{money(unfiled)} this month has no budget yet</Link> : undefined}>
          {limited.length === 0 ? (
            <Empty title="No monthly budgets yet." action={<Link href="/budgets" className="button">Add a budget</Link>}>A monthly limit for food, fun or anything else shows you where the money goes.</Empty>
          ) : (
            <>
              <RingList className="my-auto" whole={limitCents} label={`${percent(limitCents - leftCents, limitCents)}% of your monthly budgets used`} big={moneyRound(Math.abs(leftCents))} small={leftCents < 0 ? "over this month" : "left this month"}
                rows={shownBudgets.map((b) => ({ id: b.id, name: b.name, cents: b.spentCents, color: `var(--${b.color})`, text: moneyRound(b.spentCents), of: moneyRound(b.limitCents), alert: b.spentCents > b.limitCents, href: `/spending?view=month&budget=${b.id}`, side: <Stepper bare table="categories" id={b.id} name={b.name} cents={b.usualCents} per="month" step={1000} /> }))} />
              <div className="pt-2"><More href="/budgets">All budgets</More></div>
            </>
          )}
        </Card>

        <Card title="Coming up" className="lg:col-span-5" badge={before.length > 0 && <Badge>{money(before.reduce((n, c) => n + c.cents, 0))} {fixed ? "before payday" : "this week"}</Badge>}>
          {!next ? (
            <Empty title="No bills yet." action={<Link href="/bills" className="button">Add a bill</Link>}>Add your subscriptions once. We’ll set a bit aside as you’re paid so they never come as a surprise.</Empty>
          ) : (
            <>
              {paidToday.length > 0 && <ul className="mb-3 grid gap-1">{paidToday.map((t) => <li key={t.id} className="flex items-center gap-3 text-soft"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-(--done) text-(--deep-ink)"><Check aria-hidden size={16} strokeWidth={3} /></span><span className="min-w-0 flex-1 truncate"><s>{t.label}</s><span className="sr-only">, paid today</span></span><s className="amount">{money(-t.delta_cents)}</s></li>)}</ul>}
              <NextDue item={next} m={m} />
              {early.length > 0 && <ul className="mt-2 divide-y divide-line">{early.map((c) => <DueRow key={c.id} item={c} m={m} />)}</ul>}
              {next.next < m.nextPayday && (
                <p className="my-3 flex items-center gap-3 border-y border-dashed border-line py-2.5"><Wallet aria-hidden size={18} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{fixed ? "Payday" : "New week"} <span className="text-soft"><Countdown to={payday} text={`in ${daysLeft}`} /></span></span>{fixed && m.settings.typical_pay_cents > 0 && <b className="amount font-semibold">+{moneyRound(m.settings.typical_pay_cents)}</b>}</p>
              )}
              {later.length > 0 && <ul className="mt-2 divide-y divide-line">{later.map((c) => <DueRow key={c.id} item={c} m={m} />)}</ul>}
              <div className="mt-auto pt-2"><More href="/bills">All bills</More></div>
            </>
          )}
        </Card>

        <Card title="Goals" className="later lg:col-span-7" badge={goals.length > 0 && <Badge good={safe.goalsCents === 0}>{safe.goalsCents ? `${money(safe.goalsCents)} still to save` : "Saved for now"}</Badge>}>
          {goals.length === 0 ? <Empty title="Nothing to save for yet." action={<Link href="/goals" className="button">Add a goal</Link>}>A trip, a laptop, a rainy day. Give it an amount and a little each week.</Empty> : (
            <>
              <ul className={`grid grid-cols-1 gap-4 ${goals.length > 2 ? "sm:grid-cols-3" : goals.length === 2 ? "sm:grid-cols-2" : ""}`}>
                {nearest.slice(0, 3).map((g) => {
                  const put = Math.min(2000, g.leftCents);
                  return (
                    <li key={g.id} className="flex min-w-0 gap-4 sm:flex-col sm:gap-3">
                      <Link href="/goals" className="relative block w-28 shrink-0 overflow-hidden rounded-2xl sm:w-full" tabIndex={-1} aria-hidden>
                        <GoalPicture goal={g} className={`aspect-[4/3] w-full ${goals.length > 2 ? "" : goals.length === 2 ? "sm:aspect-video" : "sm:aspect-[3/1]"}`} />
                        <span className="absolute bottom-2 left-2 rounded-full bg-raised p-0.5"><Ring parts={[{ id: g.id, cents: g.savedCents, color: `var(--${g.color})` }]} whole={g.targetCents} label="" className="w-12" stroke={14}><b className="small font-semibold text-ink">{percent(g.savedCents, g.targetCents)}%</b></Ring></span>
                      </Link>
                      <div className="grid min-w-0 flex-1 content-start gap-2">
                        <p className="min-w-0"><Link href="/goals" className="block truncate font-medium">{g.name}</Link><span className="small block text-soft">{moneyRound(g.savedCents)} of {moneyRound(g.targetCents)}</span></p>
                        {put > 0 ? <AddToGoal id={g.id} name={g.name} cents={put} /> : <p className="flex min-h-11 items-center gap-2 font-medium"><Check aria-hidden size={18} />Reached</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-auto pt-2"><More href="/goals">All goals</More></div>
            </>
          )}
        </Card>

        <Card title="What changed" className="later lg:col-span-5">
          {!comparable ? <Empty title="Nothing to compare yet.">After one full month of records, this shows what went up and what came down.</Empty> : (
            <>
              <p className="small -mt-3 text-soft">Next to {shortDay(span.before.from)} to {shortDay(span.before.to)}.</p>
              {changes.length === 0 ? <p className="py-3">Everything is within {money(100)} of last month.</p> : (
                <ul className="mt-2">
                  {changes.map((c) => {
                    const { name, href } = changed(c.group);
                    return (
                      <li key={c.group ?? "none"}>
                        <Link href={href} className="row-link">
                          <span className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 truncate font-medium">{name}</span><b className="amount font-semibold">{money(Math.abs(c.gapCents))} {c.gapCents > 0 ? "more" : "less"}</b></span>
                          <span className="small block text-soft">{money(c.nowCents)}, from {money(c.beforeCents)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-auto pt-2"><More href="/reports">Full report</More></div>
            </>
          )}
        </Card>

        <Card title="Latest" className="later lg:col-span-12" badge={latest.length > 0 && <Link href="/spending" className="more -my-2">View all<ArrowRight aria-hidden size={16} /></Link>}>
          {latest.length === 0 ? <Empty title="Nothing recorded yet.">Your first coffee, bus fare or shop will show up here.</Empty>
            : <ul className="grid grid-cols-1 gap-x-10 max-lg:divide-y max-lg:divide-line lg:grid-cols-3">{latest.map((t) => <MovementRow key={t.id} t={t} m={m} />)}</ul>}
        </Card>
        <ShowMore>Show the bank, goals and more</ShowMore>
      </div>
    </>
  );
}
