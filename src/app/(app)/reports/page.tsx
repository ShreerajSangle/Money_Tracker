import { Download, Plus, Undo2 } from "lucide-react";
import Link from "next/link";
import { editPay } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty, Fold, More } from "@/components/card";
import { Bars, Compare } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { InOut } from "@/components/in-out";
import { LiveNumber } from "@/components/live";
import { AccountSelect, AddPay, Amount, EditSheet, RemoveMovement } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { RingList } from "@/components/ring";
import { ShowMore } from "@/components/show-more";
import { Quarters, Water } from "@/components/water";
import { addDays, addMonths, monthStart } from "@/lib/money/dates";
import { keptWord } from "@/lib/money/figures";
import { amountText, dayLabel, monthName, monthYear, percent, plural, shortDay, weekdayName, type MoneyText } from "@/lib/money/format";
import { byWeekday, nextToUsual, places, SMALL_CENTS, smallOnes, weekSentence, WEEKS_NEEDED } from "@/lib/money/habits";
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
  const thisMonth = m.month, firstMonth = monthStart(m.openedOn);
  const chosen = typeof query.month === "string" && /^\d{4}-\d\d-01$/.test(query.month) && query.month >= firstMonth && query.month <= thisMonth ? query.month : thisMonth;
  // This month and the one before, payment by payment, so every figure can be opened and checked.
  const span = spansFor(chosen, m.today);
  const [rows, arrived, spent, waiting, known] = await Promise.all([
    allRows<MonthRow>((a, b) => m.db.from("monthly_totals").select("month, kind, category_id, total_cents").order("month").order("kind").order("category_id").range(a, b)),
    allRows<Movement>((a, b) => m.db.from("transactions").select(movementColumns).in("kind", ["income", "savings"]).gte("occurred_on", chosen).lte("occurred_on", addDays(addMonths(chosen, 1), -1)).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
    allRows<Movement>((a, b) => m.db.from("transactions").select(movementColumns).in("kind", ["spending", "refund", "bill"]).gte("occurred_on", span.before.from).lte("occurred_on", span.now.to).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
    toReview(m.db), knownFor(m, chosen),
  ]);
  // Refunds can outweigh a month’s spending, so the sign is kept.
  const sum = (month: string, kind: string) => (kind === "income" ? 1 : -1) * rows.filter((r) => r.month === month && r.kind === kind).reduce((n, r) => n + r.total_cents, 0);
  const months: { month: string; inCents: number; billCents: number; spentCents: number; debtCents: number; keptCents: number }[] = [];
  for (let month = firstMonth; month <= thisMonth; month = addMonths(month, 1)) {
    const inCents = sum(month, "income"), billCents = sum(month, "bill"), spentCents = sum(month, "spending");
    months.unshift({ month, inCents, billCents, spentCents, debtCents: sum(month, "debt"), keptCents: inCents - billCents - spentCents });
  }
  const full = months.filter((x) => x.month < thisMonth);
  const main = months.find((x) => x.month === chosen) ?? months[0], place = months.indexOf(main);
  const pays = arrived.filter((t) => t.kind === "income" && t.delta_cents > 0), moves = arrived.filter((t) => t.kind === "savings");
  const savings = m.savings.map(({ id, name }) => ({ id, name }));
  const lines = linesOf(spent, new Set(m.budgets.map((b) => b.id))), mine = lines.filter((l) => l.day >= span.now.from);
  const comparable = m.openedOn <= span.before.from && lines.some((l) => l.day <= span.before.to), changes = comparable ? whatChanged(lines, span.now, span.before).slice(0, 5) : [];
  // Transfers sit beside the report, never inside it.
  const setAside = -moves.reduce((n, t) => n + t.bank_cents, 0);
  const name = (x: { month: string }) => monthName(x.month);
  const going = main.month === thisMonth;
  const kept = main.inCents ? Math.max(0, percent(main.keptCents, main.inCents)) : null;
  const best = full.length > 1 && full.every((x) => x.keptCents <= main.keptCents) && !going;
  const lately = months.slice(0, 6).reverse();
  const byCategory = m.budgets.map((b) => ({ name: b.name, cents: -rows.filter((r) => r.month === main.month && r.kind === "spending" && r.category_id === b.id).reduce((n, r) => n + r.total_cents, 0), color: `var(--${b.color})` }));
  const unfiled = main.spentCents - byCategory.reduce((n, c) => n + c.cents, 0);
  const went = [{ name: "Bills", cents: main.billCents, color: "var(--ink)" }, ...byCategory, { name: "No budget", cents: unfiled, color: "var(--ink-soft)" }].filter((p) => p.cents > 0).sort((a, b) => b.cents - a.cents);
  // What came in, and what became of it. The rest of the ring is what was kept.
  const parts = [...went, ...(main.keptCents > 0 && main.inCents > 0 ? [{ name: "Kept", cents: main.keptCents, color: "var(--coin)" }] : [])];
  const all = m.accounts.reduce((n, a) => n + a.balanceCents, 0), inGoals = m.goals.reduce((n, g) => n + g.savedCents, 0), owe = m.debts.reduce((n, d) => n + d.owedCents, 0);

  const groupName = (id: string | null) => (id === "bills" ? "Bills" : m.budgets.find((b) => b.id === id)?.name ?? "Spending with no budget");
  const nameOf = (id: string | null) => m.budgets.find((b) => b.id === id)?.name.toLowerCase() ?? "things with no budget";
  const usual = nextToUsual(m.spends, m.weeks, m.today, m.weekday), sentence = weekSentence(usual, nameOf, money);
  const learning = `After ${plural(WEEKS_NEEDED - m.weeks.length, "more full week")} of records, this fills in by itself.`;
  const days = byWeekday(m.spends, m.weeks), topDay = days?.reduce((a, b) => (b.cents > a.cents ? b : a));
  const dayName = (n: number) => weekdayName(addDays("2026-01-05", n - 1)); // a Monday
  const month4 = m.payments.filter((s) => s.day > addDays(m.today, -28));
  const often = places(month4).slice(0, 6), small = smallOnes(month4);
  const owedToMe = m.owed.reduce((n, o) => n + o.owed_cents, 0), own = all + inGoals + owedToMe - owe, share = main.inCents ? percent(main.keptCents, main.inCents) : 0;

  return (
    <>
      <PageHead today={m.today}
        title={main.keptCents >= 0 ? `You kept ${moneyRound(main.keptCents)} in ${name(main)}.` : `${name(main)} cost ${money(-main.keptCents)} more than came in.`}
        remark={going ? "The month isn’t over yet." : best ? "Your best month." : main.keptCents >= 0 ? "Well held." : "It happens."}
        facts={[<><b>{money(main.inCents)}</b> came in</>, <><b>{money(main.spentCents)}</b> spent</>, <><b>{money(main.billCents)}</b> of bills</>, ...(kept !== null ? [<><b>{kept}%</b> of it kept</>] : [])]}
        action={(
          <div className="flex flex-wrap gap-2">
            <Sheet title="Salary received" trigger={<><Plus aria-hidden size={18} />Salary received</>}><AddPay savings={savings} today={m.today} since={m.openedOn} choices={m.budgets} /></Sheet>
            <a href="/reports/download" className="button button-quiet"><Download aria-hidden size={18} />Download</a>
          </div>
        )}
      />
      <div className="stack">
        <Card title={monthYear(main.month)} badge={(
          <nav aria-label="Choose a month" className="flex gap-1">
            {months[place + 1] && <Link href={`/reports?month=${months[place + 1].month}`} scroll={false} className="chip small">{name(months[place + 1])}</Link>}
            {place > 0 && <Link href={`/reports?month=${months[place - 1].month}`} scroll={false} className="chip small">{name(months[place - 1])}</Link>}
          </nav>
        )}>
          <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            <section id="earned" aria-label="Earned" className="scroll-mt-6 sm:max-lg:col-span-2">
              <h3 className="mb-3 font-medium text-soft">Earned</h3>
              <DotNumber value={money(main.inCents)} className="h-9" />
              {going && <p className="small mt-3 text-soft">{money(m.receivedWeekCents)} this week, since {weekdayName(m.week)}.</p>}
              {pays.length ? (
                <ul className="mt-4 divide-y divide-line">
                  {pays.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-1 py-1">
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}{savings.length > 0 && `, into ${m.accountName(t.to_savings_id).replace(/^Main/, "main")}`}</p></div>
                      <span className="amount mr-1 font-semibold">{money(t.delta_cents)}</span>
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
              {mine.length > 0 && <Fold className="mt-2" title={`See all ${plural(new Set(mine.map((l) => l.id)).size, "payment")}`}><Lines lines={mine} money={money} /></Fold>}
            </section>
            <section aria-label="Difference">
              <h3 className="mb-3 font-medium text-soft">{main.keptCents >= 0 ? "Left over" : "Spent beyond your pay"}</h3>
              <DotNumber value={money(Math.abs(main.keptCents))} className="h-9" />
              {setAside !== 0 && <p className="mt-4 text-soft">You also moved {money(Math.abs(setAside))} {setAside > 0 ? "into savings" : "out of savings"}. That’s a transfer, so it isn’t counted here.</p>}
              {owedToMe > 0 && <p className="mt-4 text-soft">You’re still owed {money(owedToMe)} for shared costs: {m.owed.map((o) => `${o.label} ${money(o.owed_cents)}`).join(", ")}. It isn’t counted as spending or income.</p>}
              {waiting > 0 && <p className="mt-4 text-soft"><Link href="/spending#review" className="font-medium text-ink underline underline-offset-4">{plural(waiting, "entry", "entries")} to review</Link> {waiting === 1 ? "isn’t" : "aren’t"} counted here yet.</p>}
            </section>
          </div>
          {moves.length > 0 && (
            <Fold className="mt-6" title="Moved between accounts" hint={`${plural(moves.length, "transfer")}, not counted as earned or spent`}>
              <ul className="mt-1 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
                {moves.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 border-b border-line py-1.5">
                    <div className="min-w-0 flex-1"><p className="break-words font-medium">{m.transferText(t)}</p><p className="small text-soft">{dayLabel(t.occurred_on, m.today)}</p></div>
                    <span className="amount font-semibold">{money(Math.abs(t.delta_cents))}</span>
                    <RemoveMovement id={t.id} label={`Undo ${money(Math.abs(t.delta_cents))}, ${m.transferText(t)}`}><Undo2 aria-hidden size={18} /></RemoveMovement>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </Card>
        <div className="board">
          <Card title="In and out" className="lg:col-span-8" foot="Pale is money in. Bright is bills and spending. Press a month to open it.">
            {lately.some((x) => x.inCents || x.billCents || x.spentCents)
              ? <InOut months={lately.map((x) => ({ month: x.month, name: name(x), inCents: x.inCents, outCents: x.billCents + x.spentCents, href: `/reports?month=${x.month}`, on: x === main }))} />
              : <Empty title="Nothing in or out yet.">Your pay, bills and spending show up here by month.</Empty>}
          </Card>
          <Card title="Share you kept" tone="midnight" className="min-h-72 lg:col-span-4" badge={main.inCents > 0 && <Badge good={share >= 10}>{keptWord(share)}</Badge>}>
            <Water level={Math.max(0, share) / 100} /><Quarters />
            <LiveNumber value={main.inCents ? `${Math.max(0, share)}%` : "0%"} className="h-14 self-start" />
            <p className="mt-3">of what came in, {name(main)}</p>
            <p className="mt-1 max-w-[70%] text-soft">{!main.inCents ? "No pay recorded" : main.keptCents >= 0 ? `${money(main.keptCents)} kept of ${money(main.inCents)}` : `${money(-main.keptCents)} more went out`}{going ? ", so far" : ""}</p>
          </Card>
          <Card title="What changed" className="lg:col-span-7" id="changed">
            {comparable ? (
              <>
                <p className="small mt-1 text-soft">{shortDay(span.now.from)} to {shortDay(span.now.to)}, next to {shortDay(span.before.from)} to {shortDay(span.before.to)}.</p>
                {changes.length ? (
                  <ul className="mt-2 divide-y divide-line">
                    {changes.map((c) => (
                      <li key={c.group ?? "none"} className="min-w-0">
                        <Fold className="py-1.5" title={`${groupName(c.group)} ${c.group === "bills" ? "were" : "was"} ${money(Math.abs(c.gapCents))} ${c.gapCents > 0 ? "higher" : "lower"}`} hint={`${money(c.nowCents)}, from ${money(c.beforeCents)}`}>
                          <Lines lines={c.now} before={c.before} money={money} />
                        </Fold>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2">Everything is within {money(100)} of the month before.</p>}
              </>
            ) : <p className="mt-2 max-w-[60ch]">{m.openedOn > span.before.from ? `Your records start on ${shortDay(m.openedOn)}, so there’s no full month before this one to compare with yet.` : `Nothing was spent in ${monthName(span.before.from)} by then, so there’s nothing to compare with.`}</p>}
          </Card>
          <Card title="The month" className="later lg:col-span-5" foot={main.inCents ? `${money(main.inCents)} came in. Each part is where some of it went.` : undefined}>
            {parts.length ? <RingList className="my-auto" whole={main.inCents} big={moneyRound(main.billCents + main.spentCents)} small="bills and spending" label={`Where ${name(main)}’s money went. ${parts.map((p) => `${p.name} ${money(p.cents)}`).join(", ")}.`} rows={parts.map((p) => ({ ...p, id: p.name, text: money(p.cents) }))} /> : <Empty title="Nothing spent.">Bills, budgets and what you kept show up here.</Empty>}
          </Card>
          <Card title="Month by month" className="later lg:col-span-8" foot="Transfers to savings or goals, debt payments and balance corrections aren’t counted.">
            <table className="months w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Month</th>{["In", "Bills", "Spending", "Kept"].map((h, i) => <th key={h} className={`pb-2 pl-3 text-right font-medium ${phoneHides(i)}`}>{h}</th>)}</tr></thead>
              <tbody>
                {months.slice(0, 12).map((x) => (
                  <tr key={x.month} data-on={x === main || undefined}>
                    <td><Link href={`/reports?month=${x.month}`} scroll={false} aria-current={x === main ? "true" : undefined} className="inline-flex min-h-11 items-center font-medium after:absolute after:inset-0">{monthYear(x.month)}</Link></td>
                    {[x.inCents, x.billCents, x.spentCents, x.keptCents].map((c, i) => <td key={i} className={`pl-3 text-right ${phoneHides(i)} ${i === 3 ? `font-semibold ${c < 0 && x !== main ? "text-alert" : ""}` : ""}`}>{money(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Own and owe" id="own" className="lg:col-span-4" badge={<Badge>Today</Badge>}>
            <p className="mb-5 text-lg font-medium leading-snug">{money(own)}{owe ? ", less your debts." : ", and nothing owed."}</p>
            <Compare color="var(--field-edge)" rows={[{ name: "In accounts", text: money(all), value: Math.max(0, all) }, ...(inGoals ? [{ name: "In your goals", text: money(inGoals), value: inGoals }] : []), ...(owedToMe ? [{ name: "Owed to you", text: money(owedToMe), value: owedToMe }] : []), ...(owe ? [{ name: "Debts", text: money(-owe), value: owe }] : [])]} />
            <div className="mt-auto pt-2"><More href="/accounts">All accounts</More></div>
          </Card>
          <ShowMore>Show where it went and every month</ShowMore>
        </div>

        <div className="card card-plain">
          <Fold title="More about your habits" hint="Your usual week, the days that cost most, and the places you go back to">
            <div className="grid grid-cols-1 gap-x-10 gap-y-9 pt-5 lg:grid-cols-2">
              <section aria-label="Your week in a sentence" className="lg:col-span-2">
                <h3 className="mb-2 font-medium text-soft">Your week in a sentence</h3>
                {sentence ? <p className="max-w-[36ch] text-xl font-medium leading-snug tracking-tight">{sentence}</p> : <Empty title="Still learning your usual.">{learning}</Empty>}
              </section>
              <section aria-label="Which days">
                <h3 className="mb-3 flex flex-wrap items-center justify-between gap-2 font-medium text-soft">Which days{topDay && topDay.cents > 0 && <Badge>{dayName(topDay.weekday)}s cost most</Badge>}</h3>
          {days ? (
            <><Bars money={money} label={`Average spending by day of the week. ${dayName(topDay!.weekday)} is highest at ${money(topDay!.cents)}.`} bars={days.map((d) => ({ key: String(d.weekday), name: dayName(d.weekday).slice(0, 3), title: dayName(d.weekday), cents: d.cents, strong: d === topDay }))} />
              <p className="small mt-3 text-soft">Average over your last {m.weeks.length} full weeks.{topDay!.cents > 0 && ` ${dayName(topDay!.weekday)} is about ${moneyRound(topDay!.cents)}.`}</p></>
          ) : <Empty title="Still learning your week.">{learning}</Empty>}
              </section>
              <section aria-label="Each budget next to usual">
                <h3 className="mb-3 font-medium text-soft">Each budget next to usual{usual && `, by ${weekdayName(m.today)}`}</h3>
          {usual ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Budget</th><th className="pb-2 text-right font-medium max-sm:hidden">Usually</th><th className="pb-2 text-right font-medium">This week</th><th className="pb-2 text-right font-medium">Difference</th></tr></thead>
              <tbody>{usual.categories.map((c) => <tr key={c.id ?? "none"} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{m.budgets.find((b) => b.id === c.id)?.name ?? "No budget"}</td><td className="w-20 text-right max-sm:hidden">{money(c.usualCents)}</td><td className="w-24 text-right">{money(c.nowCents)}</td><td className="w-28 text-right font-semibold">{Math.abs(c.gapCents) < 100 ? "Same" : `${moneyRound(Math.abs(c.gapCents))} ${c.gapCents > 0 ? "more" : "less"}`}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="Still learning your usual.">{learning}</Empty>}
              </section>
              <section aria-label="Where you go most">
                <h3 className="mb-3 font-medium text-soft">Where you go most, last 4 weeks</h3>
          {often.length ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Name</th><th className="pb-2 text-right font-medium">Times</th><th className="pb-2 text-right font-medium">In all</th></tr></thead>
              <tbody>{often.map((p) => <tr key={p.label} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{p.label}</td><td className="w-20 text-right">{p.count}</td><td className="w-28 text-right font-semibold">{money(p.cents)}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="No repeats yet.">Use the same name each time, like tesco or coffee, and we’ll add them up.</Empty>}
              </section>
              <section aria-label="Small ones add up">
                <h3 className="mb-3 font-medium text-soft">Small ones add up</h3>
                {small.count ? (
                  <><p className="text-xl font-medium">{moneyRound(small.cents)}</p><p className="mt-1 text-soft">from {plural(small.count, "purchase")} of {money(SMALL_CENTS)} or less, in the last 4 weeks.{small.top && ` ${small.top.label} came to ${money(small.top.cents)}, over ${small.top.count} times.`}</p></>
                ) : <Empty title="No small purchases lately.">Anything of {money(SMALL_CENTS)} or less is counted here.</Empty>}
              </section>
            </div>
          </Fold>
        </div>
      </div>
    </>
  );
}

/** The payments behind a figure. They add up to it exactly. */
function Lines({ lines, before, money }: { lines: Line[]; before?: Line[]; money: MoneyText }) {
  const list = (rows: Line[]) => (rows.length ? (
    <ul className="grid grid-cols-1 gap-1">{rows.map((l, i) => <li key={i} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] gap-3"><span className="text-soft">{shortDay(l.day)}</span><span className="truncate">{l.label}</span><span className="amount">{money(l.cents)}</span></li>)}</ul>
  ) : <p className="text-soft">Nothing.</p>);
  return <div className="small grid max-h-80 gap-4 overflow-y-auto pb-3 pt-1">{before ? <><div><p className="mb-1 font-medium">This time</p>{list(lines)}</div><div><p className="mb-1 font-medium">Before</p>{list(before)}</div></> : list(lines)}</div>;
}
