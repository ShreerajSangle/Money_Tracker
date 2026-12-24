import { CalendarDays, ChartColumn, ChartPie, Coffee, Download, Gauge, MapPin, MessageCircle, PiggyBank, Repeat, Scale, Table2 } from "lucide-react";
import Link from "next/link";
import { Badge, Card, Empty } from "@/components/card";
import { Bars, Compare, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays, addMonths } from "@/lib/money/dates";
import { euro, euroRound, monthName, monthYear, percent, plural, weekdayName } from "@/lib/money/format";
import { byWeekday, nextToUsual, places, SMALL_CENTS, smallOnes, subscriptionCost, weekSentence, WEEKS_NEEDED } from "@/lib/money/habits";
import { allRows, loadMoney } from "@/lib/money/load";

export const metadata = { title: "Reports" };
// On a phone, pressing a month shows its bills and spending in the card below.
const phoneHides = (column: number) => (column === 1 || column === 2 ? "max-sm:hidden" : "");
type Row = { month: string; kind: string; category_id: string | null; total_cents: number };

export default async function Page({ searchParams }: PageProps<"/reports">) {
  const [m, query] = await Promise.all([loadMoney("/reports"), searchParams]);
  const rows = await allRows<Row>((a, b) => m.db.from("monthly_totals").select("month, kind, category_id, total_cents").order("month").order("kind").order("category_id").range(a, b));
  const thisMonth = `${m.today.slice(0, 7)}-01`;
  const sum = (month: string, kind: string) => Math.abs(rows.filter((r) => r.month === month && r.kind === kind).reduce((n, r) => n + r.total_cents, 0));
  const months: { month: string; inCents: number; billCents: number; spentCents: number; debtCents: number; keptCents: number }[] = [];
  for (let month = `${m.openedOn.slice(0, 7)}-01`; month <= thisMonth; month = addMonths(month, 1)) {
    const inCents = sum(month, "income"), billCents = sum(month, "bill"), spentCents = sum(month, "spending");
    months.unshift({ month, inCents, billCents, spentCents, debtCents: sum(month, "debt"), keptCents: inCents - billCents - spentCents });
  }
  const full = months.filter((x) => x.month < thisMonth);
  // The last finished month tells you more than one that is still going.
  const main = months.find((x) => x.month === query.month) ?? full[0] ?? months[0];
  const name = (x: { month: string }) => monthName(x.month);
  const going = main.month === thisMonth;
  const best = full.length > 1 && full.every((x) => x.keptCents <= main.keptCents) && !going;
  const lately = months.slice(0, 6).reverse();
  const most = Math.max(1, ...lately.flatMap((x) => [x.inCents, x.billCents + x.spentCents]));
  const byCategory = m.budgets.map((b) => ({ name: b.name, cents: Math.abs(rows.filter((r) => r.month === main.month && r.kind === "spending" && r.category_id === b.id).reduce((n, r) => n + r.total_cents, 0)), color: `var(--${b.color})` }));
  const unfiled = main.spentCents - byCategory.reduce((n, c) => n + c.cents, 0);
  const went = [{ name: "Bills", cents: main.billCents, color: "var(--ink)" }, ...byCategory, { name: "No budget", cents: unfiled, color: "var(--ink-soft)" }].filter((p) => p.cents > 0).sort((a, b) => b.cents - a.cents);

  const nameOf = (id: string | null) => m.budgets.find((b) => b.id === id)?.name.toLowerCase() ?? "things with no budget";
  const usual = nextToUsual(m.spends, m.weeks, m.today, m.payday), sentence = weekSentence(usual, nameOf);
  const learning = `After ${plural(WEEKS_NEEDED - m.weeks.length, "more full week")} of records, this fills in by itself.`;
  const days = byWeekday(m.spends, m.weeks), topDay = days?.reduce((a, b) => (b.cents > a.cents ? b : a));
  const dayName = (n: number) => weekdayName(addDays("2026-01-05", n - 1)); // a Monday
  const month4 = m.spends.filter((s) => s.day > addDays(m.today, -28));
  const often = places(month4).slice(0, 6), small = smallOnes(month4);
  const cost = subscriptionCost(m.bills);
  const inGoals = m.goals.reduce((n, g) => n + g.savedCents, 0), owe = m.debts.reduce((n, d) => n + d.owedCents, 0), own = m.balanceCents + inGoals - owe;

  return (
    <>
      <PageHead
        title={main.keptCents >= 0 ? `You kept ${euroRound(main.keptCents)} in ${name(main)}.` : `${name(main)} cost ${euro(-main.keptCents)} more than came in.`}
        remark={going ? "The month isn’t over yet." : best ? "Your best month." : main.keptCents >= 0 ? "Well held." : "It happens."}
        facts={[<><b>{euro(main.inCents)}</b> came in</>, <><b>{euro(main.spentCents)}</b> spent</>, <><b>{euro(main.billCents)}</b> of bills</>]}
        action={<a href="/reports/download" className="button"><Download aria-hidden size={18} />Download spending</a>}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Your week in a sentence" icon={MessageCircle} tone="moss" className="lg:col-span-4">
          {sentence ? <p className="max-w-[36ch] text-2xl font-medium leading-snug tracking-tight">{sentence}</p> : <Empty title="Still learning your usual.">{learning}</Empty>}
        </Card>

        <Card title="Which days" icon={CalendarDays} className="lg:col-span-2" badge={topDay && topDay.cents > 0 && <Badge>{dayName(topDay.weekday)}s cost most</Badge>}>
          {days ? (
            <><Bars label={`Average spending by day of the week. ${dayName(topDay!.weekday)} is highest at ${euro(topDay!.cents)}.`} bars={days.map((d) => ({ key: String(d.weekday), name: dayName(d.weekday).slice(0, 3), title: dayName(d.weekday), cents: d.cents, strong: d === topDay }))} />
              <p className="small mt-3 text-soft">Average over your last {m.weeks.length} full weeks.{topDay!.cents > 0 && ` ${dayName(topDay!.weekday)} is about ${euroRound(topDay!.cents)}.`}</p></>
          ) : <Empty title="Still learning your week.">{learning}</Empty>}
        </Card>
        <Card title="Small ones add up" icon={Coffee} tone="umber">
          {small.count ? (
            <><DotNumber value={euroRound(small.cents)} className="h-11 self-start" /><p className="mt-3 text-soft">from {plural(small.count, "purchase")} of {euro(SMALL_CENTS)} or less, in the last 4 weeks</p>
              {small.top && <p className="mt-auto pt-8">{small.top.label} came to {euro(small.top.cents)}, over {small.top.count} times.</p>}</>
          ) : <Empty title="No small purchases lately.">Anything of {euro(SMALL_CENTS)} or less is counted here.</Empty>}
        </Card>
        <Card title="Subscriptions" icon={Repeat} tone="midnight">
          {cost.yearCents ? <><DotNumber value={euroRound(cost.yearCents)} className="h-11 self-start" /><p className="mt-3 text-soft">a year, for everything on your bills list</p><p className="mt-auto pt-8">{euro(cost.monthCents)} a month across {plural(m.bills.length, "bill")}.</p></> : <Empty title="No bills yet." action={<Link href="/bills" className="button">Add a bill</Link>} />}
        </Card>
        <Card title="Where you go most" icon={MapPin} className="lg:col-span-2" badge={<Badge>Last 4 weeks</Badge>}>
          {often.length ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Name</th><th className="pb-2 text-right font-medium">Times</th><th className="pb-2 text-right font-medium">In all</th></tr></thead>
              <tbody>{often.map((p) => <tr key={p.label} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{p.label}</td><td className="w-20 text-right">{p.count}</td><td className="w-28 text-right font-semibold">{euro(p.cents)}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="No repeats yet.">Use the same name each time, like tesco or coffee, and we’ll add them up.</Empty>}
        </Card>
        <Card title="Each budget next to usual" icon={Gauge} className="lg:col-span-2" badge={usual && <Badge>By {weekdayName(m.today)}</Badge>}>
          {usual ? (
            <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Budget</th><th className="pb-2 text-right font-medium max-sm:hidden">Usually</th><th className="pb-2 text-right font-medium">This week</th><th className="pb-2 text-right font-medium">Difference</th></tr></thead>
              <tbody>{usual.categories.map((c) => <tr key={c.id ?? "none"} className="border-t border-line"><td className="max-w-0 truncate py-2.5 font-medium">{m.budgets.find((b) => b.id === c.id)?.name ?? "No budget"}</td><td className="w-20 text-right max-sm:hidden">{euro(c.usualCents)}</td><td className="w-24 text-right">{euro(c.nowCents)}</td><td className="w-28 text-right font-semibold">{Math.abs(c.gapCents) < 100 ? "Same" : `${euroRound(Math.abs(c.gapCents))} ${c.gapCents > 0 ? "more" : "less"}`}</td></tr>)}</tbody>
            </table>
          ) : <Empty title="Still learning your usual.">{learning}</Empty>}
        </Card>

        <Card title="In and out" icon={ChartColumn} tone="burgundy" className="lg:col-span-3" badge={<Badge>{plural(lately.length, "month")}</Badge>}>
          {lately.some((x) => x.inCents || x.billCents || x.spentCents) ? <>
          <div role="img" aria-label={lately.map((x) => `${name(x)}: ${euro(x.inCents)} in, ${euro(x.billCents + x.spentCents)} out`).join(". ")} className="mt-auto flex h-52 items-end justify-around gap-3 sm:gap-6">
            {lately.map((x) => (
              <div key={x.month} className="flex h-full max-w-52 flex-1 flex-col justify-end gap-2 text-center" title={`${name(x)}: ${euro(x.inCents)} in, ${euro(x.billCents + x.spentCents)} out`}>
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
          {main.inCents ? <><DotNumber value={`${Math.max(0, percent(main.keptCents, main.inCents))}%`} className="h-11 self-start" /><p className="mt-3">of {name(main)}’s pay</p><p className="small mt-auto pt-8">{euro(Math.max(0, main.keptCents))} for goals, debts and later.</p></> : <Empty title={`No pay in ${name(main)}.`}>It counts once you confirm a payday.</Empty>}
        </Card>

        <Card title="Month by month" icon={Table2} className="lg:col-span-2">
          <table className="w-full">
              <thead><tr className="small text-left text-soft"><th className="pb-2 font-medium">Month</th>{["In", "Bills", "Spending", "Kept"].map((h, i) => <th key={h} className={`pb-2 pl-3 text-right font-medium ${phoneHides(i)}`}>{h}</th>)}</tr></thead>
              <tbody>
                {months.slice(0, 12).map((x) => (
                  <tr key={x.month} className={`border-t border-line ${x === main ? "font-semibold" : ""}`}>
                    <td className="py-1"><Link href={`/reports?month=${x.month}`} scroll={false} aria-current={x === main ? "true" : undefined} className="inline-flex min-h-10 items-center underline decoration-line underline-offset-4 hover:decoration-current">{monthYear(x.month)}</Link></td>
                    {[x.inCents, x.billCents, x.spentCents, x.keptCents].map((c, i) => <td key={i} className={`pl-3 text-right ${phoneHides(i)} ${i === 3 && c < 0 ? "text-alert" : ""}`}>{euro(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          <p className="small mt-3 text-soft">Balance corrections, goal savings and debt payments aren’t counted.</p>
        </Card>
        <Card title={name(main)} icon={ChartPie} badge={<Badge>Where it went</Badge>}>
          {went.length ? <Split parts={went} label={`Where ${name(main)}'s money went. ${went[0].name} was the largest.`} /> : <Empty title="Nothing spent." />}
        </Card>
        <Card title="Own and owe" icon={Scale} tone="moss" badge={<Badge>Today</Badge>}>
          <DotNumber value={euroRound(own)} className="h-11 self-start" /><p className="mb-6 mt-3 text-soft">what you own, less your debts</p>
          <div className="mt-auto"><Compare color="var(--good)" rows={[{ name: "In the bank", text: euro(m.balanceCents), value: Math.max(0, m.balanceCents) }, { name: "In your goals", text: euro(inGoals), value: inGoals }, { name: "Debts", text: euro(-owe), value: owe }]} /></div>
        </Card>
      </div>
    </>
  );
}
