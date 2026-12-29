import Link from "next/link";
import { confirmPay } from "@/app/actions/money";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Fold, More } from "@/components/card";
import { Bar } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { Amount, PaidInto, QuickAdd } from "@/components/money-fields";
import { comingUp, DueRow, MovementRow } from "@/components/movement";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { requireMember } from "@/lib/access";
import { amountText, longDay, plural, shortDay, weekdayName } from "@/lib/money/format";
import { linesOf, spansFor, whatChanged } from "@/lib/money/insights";
import { loadMoney, type Money } from "@/lib/money/load";
import { toReview } from "@/lib/smart/review";

export const metadata = { title: "Overview" };

function remark(m: Money) {
  if (m.unanswered.length) return "Did your pay arrive?";
  if (m.safe.cause) return `${m.safe.cause[0].toUpperCase()}${m.safe.cause.slice(1)} is what doesn’t fit.`;
  const tight = m.monthly.filter((b) => b.limitCents > 0 && b.spentCents >= b.limitCents * 0.8).sort((a, b) => b.spentCents / b.limitCents - a.spentCents / a.limitCents)[0];
  return tight ? `Go easy on ${tight.name.toLowerCase()}.` : "You’re on track.";
}

/** Three questions, in order: am I on track, where did it go, and what changed. */
export default async function Page() {
  const { db } = await requireMember("/");
  const [m, waiting] = await Promise.all([loadMoney("/"), toReview(db)]);
  const { money, moneyRound, safe, today } = m;
  // Without a fixed payday, plans run to the end of the week.
  const fixed = m.pay.cadence !== "irregular", weeklyPay = m.pay.cadence === "weekly";
  const used = safe.safeCents + m.spentCents;

  const limited = m.monthly.filter((b) => !b.noLimit), leftCents = limited.reduce((n, b) => n + b.limitCents - b.spentCents, 0);
  const paidBills = -m.months.filter((r) => r.month === m.month && r.kind === "bill").reduce((n, r) => n + r.total_cents, 0);
  const unfiled = m.thisMonth.filter((s) => !s.categoryId).reduce((n, s) => n + s.cents, 0);
  const went = [
    ...m.monthly.map((b) => ({ key: b.id, name: b.name, cents: b.spentCents, limitCents: b.noLimit ? null : b.limitCents, color: `var(--${b.color})`, href: `/spending?view=month&budget=${b.id}` })),
    { key: "bills", name: "Bills", cents: paidBills, limitCents: null, color: "", href: "/bills" },
    { key: "none", name: "No budget", cents: unfiled, limitCents: null, color: "", href: "/spending?view=month&budget=none" },
  ].filter((w) => w.cents > 0 || w.limitCents !== null).sort((a, b) => b.cents - a.cents).slice(0, 5);

  // This month so far, next to the same days of the last one.
  const span = spansFor(m.month, today), lines = linesOf(m.recent, new Set(m.budgets.map((b) => b.id)));
  const comparable = m.openedOn <= span.before.from && lines.some((l) => l.day >= span.before.from && l.day <= span.before.to);
  const changes = comparable ? whatChanged(lines, span.now, span.before).slice(0, 3) : [];
  const changed = (id: string | null) => (id === "bills" ? { name: "Bills", href: "/bills" } : { name: m.budgets.find((b) => b.id === id)?.name ?? "No budget", href: `/spending?view=month&budget=${id ?? "none"}` });

  const coming = comingUp(m), before = coming.filter((c) => c.next < m.nextPayday);
  const latest = m.recent.filter((t) => t.kind !== "opening" && t.kind !== "adjustment").slice(0, 3);

  return (
    <>
      <PageHead today={today}
        title={safe.missingCents ? `You’re ${money(safe.missingCents)} short.` : `You can spend ${moneyRound(safe.perDayCents)} a day.`}
        remark={remark(m)}
        facts={[<>{fixed ? "Payday" : "A new week"} in <b>{plural(safe.days, "day")}</b></>, ...(waiting ? [<Link key="review" href="/spending#review" className="link font-medium text-ink">{plural(waiting, "entry", "entries")} to review</Link>] : [])]}
      />
      {m.unanswered.length > 0 ? (
        <Card title={`Pay for ${longDay(m.unanswered[0])}`} className="mb-5 max-w-xl">
          <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0] }} key={m.unanswered[0]} className="grid gap-3" submit="Add my salary">
            <Amount label="What you received" name="amount" defaultValue={m.settings.typical_pay_cents ? amountText(m.settings.typical_pay_cents) : undefined} hint="It only counts once you add it here." />
            <Field label="Day it arrived" name="day" type="date" defaultValue={m.unanswered[0]} min={m.openedOn} max={today} required />
            <PaidInto savings={m.savings.map(({ id, name }) => ({ id, name }))} />
          </ActionForm>
          <ActionForm action={confirmPay} hidden={{ payday: m.unanswered[0], amount: "0", none: "1" }} key={`no-${m.unanswered[0]}`} className="mt-2 grid gap-2" submit={weeklyPay ? "No pay that week" : "No pay this time"} buttonClass="button button-quiet" />
        </Card>
      ) : <div className="mb-6 max-w-2xl max-md:hidden"><QuickAdd choices={m.budgets} today={today} since={m.openedOn} lastPeople={m.lastPeople} compact /></div>}

      <div className="screen">
        <div className="stack">
          <Card title="Safe to spend" tone="midnight" className="min-h-72" badge={<Badge good={!safe.missingCents}>{safe.missingCents ? "Short" : "On track"}</Badge>}>
            <Water level={used ? (safe.safeCents / used) * 0.72 : 0} coins={safe.safeCents < 1_000_00} />
            <DotNumber value={moneyRound(safe.safeCents)} className="h-16 self-start max-sm:h-14" />
            <p className="mt-3">until {fixed ? "payday, " : ""}{weekdayName(m.nextPayday)} {shortDay(m.nextPayday)}</p>
            <p className="mt-1 text-soft">{m.spentCents ? `${money(m.spentCents)} spent since ${weekdayName(m.week)}` : `Nothing spent since ${weekdayName(m.week)}`}</p>
            <Fold title="How this is worked out" className="mt-auto pt-6">
              <dl className="grid gap-1.5 pt-1">
                {([["Main account", m.balanceCents], ["Set aside for bills", -safe.billsCents], [weeklyPay || !fixed ? "For goals this week" : "For goals", -safe.goalsCents], ["For debts", -safe.debtsCents], ["Cushion", -m.settings.cushion_cents]] as const)
                  .filter(([, cents], i) => i === 0 || cents !== 0)
                  .map(([name, cents]) => <div key={name} className="flex justify-between gap-4"><dt>{name}</dt><dd className="font-semibold">{money(cents)}</dd></div>)}
              </dl>
            </Fold>
          </Card>
          <Card title="Where it went this month" badge={limited.length > 0 && <Badge>{leftCents < 0 ? `${money(-leftCents)} over` : `${money(leftCents)} left`}</Badge>}>
            {went.length === 0 ? (
              <Empty title="No monthly budgets yet." action={<Link href="/budgets" className="button">Add a budget</Link>}>A monthly limit for food, fun or anything else shows you where the money goes.</Empty>
            ) : (
              <>
                <ul>
                  {went.map((w) => (
                    <li key={w.key}>
                      <Link href={w.href} className="row-link">
                        <span className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 truncate font-medium">{w.name}</span><span className="amount"><b className={`font-semibold ${w.limitCents !== null && w.cents > w.limitCents ? "text-alert" : ""}`}>{money(w.cents)}</b>{w.limitCents !== null && <span className="text-soft"> of {money(w.limitCents)}</span>}</span></span>
                        {w.limitCents !== null && <span className="mt-2 block"><Bar value={w.cents} of={w.limitCents} color={w.color} label={w.name} /></span>}
                      </Link>
                    </li>
                  ))}
                </ul>
                <More href="/budgets">All budgets</More>
              </>
            )}
          </Card>
        </div>

        <div className="stack">
          <Card title="What changed">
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
                <More href="/reports">Full report</More>
              </>
            )}
          </Card>
          <Card title="Coming up" badge={before.length > 0 && <Badge>{money(before.reduce((n, c) => n + c.cents, 0))} {fixed ? "before payday" : "this week"}</Badge>}>
            {coming.length === 0 ? (
              <Empty title="No bills yet." action={<Link href="/bills" className="button">Add a bill</Link>}>Add your subscriptions once. We’ll set a bit aside as you’re paid so they never come as a surprise.</Empty>
            ) : <><ul className="divide-y divide-line">{coming.slice(0, 3).map((c) => <DueRow key={c.id} item={c} m={m} />)}</ul><More href="/bills">All bills</More></>}
          </Card>
          <Card title="Latest" className="max-md:hidden">
            {latest.length === 0 ? <Empty title="Nothing recorded yet.">Your first coffee, bus fare or shop will show up here.</Empty>
              : <><ul className="divide-y divide-line">{latest.map((t) => <MovementRow key={t.id} t={t} m={m} />)}</ul><div className="mt-2"><More href="/spending">All payments</More></div></>}
          </Card>
        </div>
      </div>
    </>
  );
}
