import { CalendarDays, CalendarRange, ChartColumn, ChartPie, Coffee, Download, Gauge, MapPin, Undo2, MessageCircle, PiggyBank, Plus, Repeat, Scale, Table2 } from "lucide-react";
import Link from "next/link";
import { editPay } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bars, Compare, dayLabel, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { AccountSelect, AddPay, Amount, EditSheet, RemoveMovement } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays, addMonths } from "@/lib/money/dates";
import { amountText, monthName, monthYear, percent, plural, shortDay, weekdayName, type MoneyText } from "@/lib/money/format";
import { byWeekday, nextToUsual, places, SMALL_CENTS, smallOnes, subscriptionCost, weekSentence, WEEKS_NEEDED } from "@/lib/money/habits";
import { linesOf, spansFor, whatChanged, type Line } from "@/lib/money/insights";
import { allRows, loadMoney, movementColumns, type Movement, type MonthRow } from "@/lib/money/load";
import { PaymentWarnings } from "@/components/review";
import { checkPayment } from "@/lib/smart/checks";
import { knownFor, toReview } from "@/lib/smart/review";

export const metadata = { title: "Reports" };
// On a phone, pressing a month shows its bills and spending in the card below.
const phoneHides = (column: number) => (column === 1 || column === 2 ? "max-sm:hidden" : "");

export default async function Page({ searchParams }: PageProps<"/reports">) {
  const [m, query] = await Promise.all([loadMoney("/reports"), searchParams]);
  const { money, moneyRound } = m;
  const rows = await allRows<MonthRow>((a, b) => m.db.from("monthly_totals").select("month, kind, category_id, total_cents").order("month").order("kind").order("category_id").range(a, b));
  const thisMonth = m.month;
  // Refunds can outweigh a month’s spending, so the sign is kept.
  const sum = (month: string, kind: string) => (kind === "income" ? 1 : -1) * rows.filter((r) => r.month === month && r.kind === kind).reduce((n, r) => n + r.total_cents, 0);
  const months: { month: string; inCents: number; billCents: number; spentCents: number; debtCents: number; keptCents: number }[] = [];
  for (let month = `${m.openedOn.slice(0, 7)}-01`; month <= thisMonth; month = addMonths(month, 1)) {
    const inCents = sum(month, "income"), billCents = sum(month, "bill"), spentCents = sum(month, "spending");
    months.unshift({ month, inCents, billCents, spentCents, debtCents: sum(month, "debt"), keptCents: inCents - billCents - spentCents });
  }
  const full = months.filter((x) => x.month < thisMonth);
  const main = months.find((x) => x.month === query.month) ?? months[0], place = months.indexOf(main);
  const arrived = await m.db.from("transactions").select(movementColumns).in("kind", ["income", "savings"]).gte("occurred_on", main.month).lte("occurred_on", addDays(addMonths(main.month, 1), -1)).order("occurred_on", { ascending: false }).order("created_at", { ascending: false });
  if (arrived.error) throw new Error("Could not load your pay");
  const pays = (arrived.data as Movement[]).filter((t) => t.kind === "income" && t.delta_cents > 0), moves = (arrived.data as Movement[]).filter((t) => t.kind === "savings");
  const savings = m.savings.map(({ id, name }) => ({ id, name }));
  // This month and the one before, payment by payment, so every figure can be opened and checked.
  const span = spansFor(main.month, m.today), [spent, waiting, known] = await Promise.all([
    allRows<Movement>((a, b) => m.db.from("transactions").select(movementColumns).in("kind", ["spending", "refund", "bill"]).gte("occurred_on", span.before.from).lte("occurred_on", span.now.to).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
    toReview(m), knownFor(m, main.month),
  ]);
  const lines = linesOf(spent, new Set(m.budgets.map((b) => b.id))), mine = lines.filter((l) => l.day >= span.now.from);
  const comparable = m.openedOn <= span.before.from && lines.some((l) => l.day <= span.before.to), changes = comparable ? whatChanged(lines, span.now, span.before).slice(0, 5) : [];
  // Transfers sit beside the report, never inside it.
  const setAside = -moves.reduce((n, t) => n + t.bank_cents, 0);
  const name = (x: { month: string }) => monthName(x.month);
  const going = main.month === thisMonth;
  const best = full.length > 1 && full.every((x) => x.keptCents <= main.keptCents) && !going;
  const lately = months.slice(0, 6).reverse();
  const most = Math.max(1, ...lately.flatMap((x) => [x.inCents, x.billCents + x.spentCents]));
  const byCategory = m.budgets.map((b) => ({ name: b.name, cents: -rows.filter((r) => r.month === main.month && r.kind === "spending" && r.category_id === b.id).reduce((n, r) => n + r.total_cents, 0), color: `var(--${b.color})` }));
  const unfiled = main.spentCents - byCategory.reduce((n, c) => n + c.cents, 0);
  const went = [{ name: "Bills", cents: main.billCents, color: "var(--ink)" }, ...byCategory, { name: "No budget", cents: unfiled, color: "var(--ink-soft)" }].filter((p) => p.cents > 0).sort((a, b) => b.cents - a.cents);

  const groupName = (id: string | null) => (id === "bills" ? "Bills" : m.budgets.find((b) => b.id === id)?.name ?? "Spending with no budget");
  const nameOf = (id: string | null) => m.budgets.find((b) => b.id === id)?.name.toLowerCase() ?? "things with no budget";
  const usual = nextToUsual(m.spends, m.weeks, m.today, m.weekday), sentence = weekSentence(usual, nameOf, money);
  const learning = `After ${plural(WEEKS_NEEDED - m.weeks.length, "more full week")} of records, this fills in by itself.`;
  const days = byWeekday(m.spends, m.weeks), topDay = days?.reduce((a, b) => (b.cents > a.cents ? b : a));
  const dayName = (n: number) => weekdayName(addDays("2026-01-05", n - 1)); // a Monday
  const month4 = m.payments.filter((s) => s.day > addDays(m.today, -28));
  const often = places(month4).slice(0, 6), small = smallOnes(month4);
  const cost = subscriptionCost(m.bills.map((b) => ({ cents: b.shareCents, cadence: b.cadence })));
  const inGoals = m.goals.reduce((n, g) => n + g.savedCents, 0), owe = m.debts.reduce((n, d) => n + d.owedCents, 0), inSavings = m.savings.reduce((n, s) => n + s.balanceCents, 0), owedToMe = m.owed.reduce((n, o) => n + o.owed_cents, 0), own = m.balanceCents + inGoals + inSavings + owedToMe - owe;

  return (
    <>
      <PageHead today={m.today}
        title={main.keptCents >= 0 ? `You kept ${moneyRound(main.keptCents)} in ${name(main)}.` : `${name(main)} cost ${money(-main.keptCents)} more than came in.`}
        remark={going ? "The month isn’t over yet." : best ? "Your best month." : main.keptCents >= 0 ? "Well held." : "It happens."}
        facts={[<><b>{money(main.inCents)}</b> came in</>, <><b>{money(main.spentCents)}</b> spent</>, <><b>{money(main.billCents)}</b> of bills</>]}
        action={(
          <div className="flex flex-wrap gap-2">
            <Sheet title="Salary received" trigger={<><Plus aria-hidden size={18} />Salary received</>}><AddPay savings={savings} today={m.today} since={m.openedOn} choices={m.budgets} /></Sheet>
            <a href="/reports/download" className="button button-quiet"><Download aria-hidden size={18} />Download</a>
          </div>
        )}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title={monthYear(main.month)} icon={CalendarRange} className="lg:col-span-4" badge={(
          <nav aria-label="Choose a month" className="flex gap-1">
            {months[place + 1] && <Link href={`/reports?month=${months[place + 1].month}`} scroll={false} className="chip small">{name(months[place + 1])}</Link>}
            {place > 0 && <Link href={`/reports?month=${months[place - 1].month}`} scroll={false} className="chip small">{name(months[place - 1])}</Link>}
          </nav>
        )}>
          <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            <section aria-label="Earned" className="sm:max-lg:col-span-2">
              <h3 className="mb-3 font-medium text-soft">Earned</h3>
              <DotNumber value={money(main.inCents)} className="h-9" />
              {going && <p className="small mt-3 text-soft">{money(m.receivedWeekCents)} this week, since {weekdayName(m.week)}.</p>}
              {pays.length ? (
                <ul className="mt-4 divide-y divide-line">
                  {pays.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-1 py-1">
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}{savings.length > 0 && `, into ${m.accountName(t.to_savings_id).replace(/^Main/, "main")}`}</p></div>
                      <span className="mr-1 font-semibold">{money(t.delta_cents)}</span>
                      <EditSheet title="Edit this payment" name={`${t.label} on ${dayLabel(t.occurred_on, m.today)}`}>
                        <ActionForm action={editPay} hidden={{ id: t.id }} submit="Save">
                          <Amount label="What you received" name="amount" defaultValue={amountText(t.delta_cents)} required />
                          <Field label="Day it arrived" name="day" type="date" defaultValue={t.occurred_on} min={m.openedOn} max={m.today} required />
                          {savings.length > 0 && <AccountSelect label="Which account did it go into?" name="into" savings={savings} defaultValue={t.to_savings_id ?? ""} />}
                        </ActionForm>
                      </EditSheet>
                      <RemoveMovement id={t.id} label={`Delete ${t.label} on ${dayLabel(t.occurred_on, m.today)}`} ask={`Delete ${money(t.delta_cents)} from ${dayLabel(t.occurred_on, m.today)}? It comes off your ${m.accountName(t.to_savings_id).replace(/^Main/, "main")}.`} />
                      <div className="grid w-full gap-2 empty:hidden"><PaymentWarnings id={t.id} name={t.label} warnings={checkPayment(t, known)} /></div>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-soft">{going ? "Nothing yet. Add your salary when it arrives." : "Nothing was recorded."}</p>}
            </section>
            <section aria-label="Spent">
              <h3 className="mb-3 font-medium text-soft">Spent</h3>
              <DotNumber value={money(main.billCents + main.spentCents)} className="h-9" />
              <dl className="mt-4 grid gap-2">
                <div className="flex justify-between gap-3"><dt>Everyday spending</dt><dd className="font-semibold">{money(main.spentCents)}</dd></div>
                <div className="flex justify-between gap-3"><dt>Bills</dt><dd className="font-semibold">{money(main.billCents)}</dd></div>
              </dl>
              {mine.length > 0 && <Payments title={`See all ${plural(new Set(mine.map((l) => l.id)).size, "payment")}`} lines={mine} money={money} />}
            </section>
            <section aria-label="Difference">
              <h3 className="mb-3 font-medium text-soft">{main.keptCents >= 0 ? "Left over" : "Spent beyond your pay"}</h3>
              <DotNumber value={money(Math.abs(main.keptCents))} className="h-9" />
              {setAside !== 0 && <p className="mt-4 text-soft">You also moved {money(Math.abs(setAside))} {setAside > 0 ? "into savings" : "out of savings"}. That’s a transfer, so it isn’t counted here.</p>}
              {owedToMe > 0 && <p className="mt-4 text-soft">You’re still owed {money(owedToMe)} for shared costs: {m.owed.map((o) => `${o.label} ${money(o.owed_cents)}`).join(", ")}. It isn’t counted as spending or income.</p>}
              {waiting > 0 && <p className="mt-4 text-soft"><Link href="/spending#review" className="font-medium text-ink underline underline-offset-4">{plural(waiting, "entry", "entries")} to review</Link> {waiting === 1 ? "isn’t" : "aren’t"} counted here yet.</p>}
            </section>
          </div>
          <section aria-labelledby="changed" className="mt-8">
            <h3 id="changed" className="font-medium text-soft">What changed</h3>
            {comparable ? (
              <>
                <p className="small mt-1 text-soft">{shortDay(span.now.from)} to {shortDay(span.now.to)}, next to {shortDay(span.before.from)} to {shortDay(span.before.to)}.</p>
                {changes.length ? (
                  <ul className="mt-2 grid grid-cols-1 gap-x-10 lg:grid-cols-2">
                    {changes.map((c) => (
                      <li key={c.group ?? "none"} className="min-w-0 border-b border-line py-2">
                        <p className="font-medium">{groupName(c.group)} {c.group === "bills" ? "were" : "was"} {money(Math.abs(c.gapCents))} {c.gapCents > 0 ? "higher" : "lower"}: {money(c.nowCents)}, from {money(c.beforeCents)}.</p>
                        <Payments title={`See the payments for ${groupName(c.group).toLowerCase()}`} lines={c.now} before={c.before} money={money} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2">Everything is within {money(100)} of the month before.</p>}
              </>
            ) : <p className="mt-2 max-w-[60ch]">{m.openedOn > span.before.from ? `Your records start on ${shortDay(m.openedOn)}, so there’s no full month before this one to compare with yet.` : `Nothing was spent in ${monthName(span.before.from)} by then, so there’s nothing to compare with.`}</p>}
          </section>
          {moves.length > 0 && (
            <section aria-label="Moved between accounts" className="mt-8">
              <h3 className="font-medium text-soft">Moved between accounts</h3>
              <ul className="mt-2 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
                {moves.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 border-b border-line py-1.5">
                    <div className="min-w-0 flex-1"><p className="break-words font-medium">{m.transferText(t)}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
                    <span className="font-semibold">{money(Math.abs(t.delta_cents))}</span>
                    <RemoveMovement id={t.id} label={`Undo ${money(Math.abs(t.delta_cents))}, ${m.transferText(t)}`}><Undo2 aria-hidden size={18} /></RemoveMovement>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </Card>
        <Card title="Your week in a sentence" icon={MessageCircle} tone="moss" className="lg:col-span-4">
          {sentence ? <p className="max-w-[36ch] text-2xl font-medium leading-snug tracking-tight">{sentence}</p> : <Empty title="Still learning your usual.">{learning}</Empty>}
        </Card>

        <Card title="Which days" icon={CalendarDays} className="lg:col-span-2" badge={topDay && topDay.cents > 0 && <Badge>{dayName(topDay.weekday)}s cost most</Badge>}>
          {days ? (
            <><Bars money={money} label={`Average spending by day of the week. ${dayName(topDay!.weekday)} is highest at ${money(topDay!.cents)}.`} bars={days.map((d) => ({ key: String(d.weekday), name: dayName(d.weekday).slice(0, 3), title: dayName(d.weekday), cents: d.cents, strong: d === topDay }))} />
              <p className="small mt-3 text-soft">Average over your last {m.weeks.length} full weeks.{topDay!.cents > 0 && ` ${dayName(topDay!.weekday)} is about ${moneyRound(topDay!.cents)}.`}</p></>
          ) : <Empty title="Still learning your week.">{learning}</Empty>}
        </Card>
        <Card title="Small ones add up" icon={Coffee} tone="umber">
          {small.count ? (
            <><DotNumber value={moneyRound(small.cents)} className="h-11 self-start" /><p className="mt-3 text-soft">from {plural(small.count, "purchase")} of {money(SMALL_CENTS)} or less, in the last 4 weeks</p>
              {small.top && <p className="mt-auto pt-8">{small.top.label} came to {money(small.top.cents)}, over {small.top.count} times.</p>}</>
          ) : <Empty title="No small purchases lately.">Anything of {money(SMALL_CENTS)} or less is counted here.</Empty>}
        </Card>
        <Card title="Subscriptions" icon={Repeat} tone="midnight">
          {cost.yearCents ? <><DotNumber value={moneyRound(cost.yearCents)} className="h-11 self-start" /><p className="mt-3 text-soft">a year, for everything on your bills list</p><p className="mt-auto pt-8">{money(cost.monthCents)} a month across {plural(m.bills.length, "bill")}.</p></> : <Empty title="No bills yet." action={<Link href="/bills" className="button">Add a bill</Link>} />}
        </Card>
        <Card title="Where you go most" icon={MapPin} className="lg:col-span-2" badge={<Badge>Last 4 weeks</Badge>}>
          {often.length ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Name</th><th className="pb-2 text-right font-medium">Times</th><th className="pb-2 text-right font-medium">In all</th></tr></thead>
              <tbody>{often.map((p) => <tr key={p.label} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{p.label}</td><td className="w-20 text-right">{p.count}</td><td className="w-28 text-right font-semibold">{money(p.cents)}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="No repeats yet.">Use the same name each time, like tesco or coffee, and we’ll add them up.</Empty>}
        </Card>
        <Card title="Each budget next to usual" icon={Gauge} className="lg:col-span-2" badge={usual && <Badge>By {weekdayName(m.today)}</Badge>}>
          {usual ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Budget</th><th className="pb-2 text-right font-medium max-sm:hidden">Usually</th><th className="pb-2 text-right font-medium">This week</th><th className="pb-2 text-right font-medium">Difference</th></tr></thead>
              <tbody>{usual.categories.map((c) => <tr key={c.id ?? "none"} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{m.budgets.find((b) => b.id === c.id)?.name ?? "No budget"}</td><td className="w-20 text-right max-sm:hidden">{money(c.usualCents)}</td><td className="w-24 text-right">{money(c.nowCents)}</td><td className="w-28 text-right font-semibold">{Math.abs(c.gapCents) < 100 ? "Same" : `${moneyRound(Math.abs(c.gapCents))} ${c.gapCents > 0 ? "more" : "less"}`}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="Still learning your usual.">{learning}</Empty>}
        </Card>

        <Card title="In and out" icon={ChartColumn} tone="burgundy" className="lg:col-span-3" badge={<Badge>{plural(lately.length, "month")}</Badge>}>
          {lately.some((x) => x.inCents || x.billCents || x.spentCents) ? <>
          <div role="img" aria-label={lately.map((x) => `${name(x)}: ${money(x.inCents)} in, ${money(x.billCents + x.spentCents)} out`).join(". ")} className="mt-auto flex h-52 items-end justify-around gap-3 sm:gap-6">
            {lately.map((x) => (
              <div key={x.month} className="flex h-full max-w-52 flex-1 flex-col justify-end gap-2 text-center" title={`${name(x)}: ${money(x.inCents)} in, ${money(x.billCents + x.spentCents)} out`}>
                <div className="flex h-full items-end gap-1">
                  {[x.inCents, x.billCents + x.spentCents].map((cents, i) => <div key={i} className="flex-1 rounded-md" style={{ height: `${Math.max(1.5, (cents / most) * 100)}%`, background: i ? "var(--ink)" : "color-mix(in oklab, var(--ink) 38%, transparent)" }} />)}
                </div>
                <span className={`small ${x === main ? "font-semibold" : "text-soft"}`}>{name(x).slice(0, 3)}</span>
              </div>
            ))}
          </div>
          <p className="small mt-3 text-soft">Pale is money in. Bright is bills and spending.</p>
          </> : <Empty title="Nothing in or out yet.">Your pay, bills and spending show up here by month.</Empty>}
        </Card>
        <Card title="Share you kept" icon={PiggyBank} tone="midnight" className="min-h-72">
          <Water level={main.inCents ? (main.keptCents / main.inCents) * 0.8 : 0} />
          {main.inCents ? <><DotNumber value={`${Math.max(0, percent(main.keptCents, main.inCents))}%`} className="h-11 self-start" /><p className="mt-3">of {name(main)}’s pay</p><p className="small mt-auto pt-8">{money(Math.max(0, main.keptCents))} for goals, debts and later.</p></> : <Empty title={`No pay in ${name(main)}.`}>It counts once you add it.</Empty>}
        </Card>

        <Card title="Month by month" icon={Table2} className="lg:col-span-2">
          <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Month</th>{["In", "Bills", "Spending", "Kept"].map((h, i) => <th key={h} className={`pb-2 pl-3 text-right font-medium ${phoneHides(i)}`}>{h}</th>)}</tr></thead>
              <tbody>
                {months.slice(0, 12).map((x) => (
                  <tr key={x.month} className={`border-t border-line ${x === main ? "font-semibold" : ""}`}>
                    <td className="py-1"><Link href={`/reports?month=${x.month}`} scroll={false} aria-current={x === main ? "true" : undefined} className="inline-flex min-h-10 items-center underline decoration-line underline-offset-4 hover:decoration-current">{monthYear(x.month)}</Link></td>
                    {[x.inCents, x.billCents, x.spentCents, x.keptCents].map((c, i) => <td key={i} className={`pl-3 text-right ${phoneHides(i)} ${i === 3 && c < 0 ? "text-alert" : ""}`}>{money(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          <p className="small mt-3 text-soft">Transfers to savings or goals, debt payments and balance corrections aren’t counted.</p>
        </Card>
        <Card title={name(main)} icon={ChartPie} badge={<Badge>Where it went</Badge>}>
          {went.length ? <Split money={money} parts={went} label={`Where ${name(main)}'s money went. ${went[0].name} was the largest.`} /> : <Empty title="Nothing spent." />}
        </Card>
        <Card title="Own and owe" icon={Scale} tone="moss" badge={<Badge>Today</Badge>}>
          <DotNumber value={moneyRound(own)} className="h-11 self-start" /><p className="mb-6 mt-3 text-soft">what you own, less your debts</p>
          <div className="mt-auto"><Compare color="var(--good)" rows={[{ name: "Main account", text: money(m.balanceCents), value: Math.max(0, m.balanceCents) }, ...(m.savings.length ? [{ name: "In savings", text: money(inSavings), value: Math.max(0, inSavings) }] : []), { name: "In your goals", text: money(inGoals), value: inGoals }, ...(owedToMe ? [{ name: "Owed to you", text: money(owedToMe), value: owedToMe }] : []), { name: "Debts", text: money(-owe), value: owe }]} /></div>
        </Card>
      </div>
    </>
  );
}

/** The payments behind a figure. They add up to it exactly. */
function Payments({ title, lines, before, money }: { title: string; lines: Line[]; before?: Line[]; money: MoneyText }) {
  const list = (rows: Line[]) => (rows.length ? (
    <ul className="grid grid-cols-1 gap-1">{rows.map((l, i) => <li key={i} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] gap-3"><span className="text-soft">{shortDay(l.day)}</span><span className="truncate">{l.label}</span><span>{money(l.cents)}</span></li>)}</ul>
  ) : <p className="text-soft">Nothing.</p>);
  return (
    <details className="small mt-1">
      <summary className="min-h-11 cursor-pointer content-center text-soft">{title}</summary>
      <div className="grid max-h-80 gap-4 overflow-y-auto pb-3">{before ? <><div><p className="mb-1 font-medium">This time</p>{list(lines)}</div><div><p className="mb-1 font-medium">Before</p>{list(before)}</div></> : list(lines)}</div>
    </details>
  );
}
