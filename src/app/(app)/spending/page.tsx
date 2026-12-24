import { ChartColumn, ChartPie, Gauge, Plus, ReceiptText, Search } from "lucide-react";
import Link from "next/link";
import { editSpending } from "@/app/actions/money";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bars, Compare, dayLabel, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, CategorySelect, EditSheet, QuickAdd, RemoveMovement, Select } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { addDays, daysBetween } from "@/lib/money/dates";
import { amountText, euro, euroRound, longDay, plural, shortDay, weekdayName } from "@/lib/money/format";
import { nextToUsual, WEEKS_NEEDED } from "@/lib/money/habits";
import { loadMoney, movementColumns, type Movement } from "@/lib/money/load";

export const metadata = { title: "Spending" };
const PER_PAGE = 25;

export default async function Page({ searchParams }: PageProps<"/spending">) {
  const [m, query] = await Promise.all([loadMoney("/spending"), searchParams]);
  const { today, budgets } = m;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 60) : "";
  const budget = budgets.find((b) => b.id === query.budget);
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);

  let list = m.db.from("transactions").select(movementColumns).eq("kind", "spending");
  if (q) list = list.ilike("label", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  if (budget) list = list.eq("category_id", budget.id);
  // One extra row says whether there is another page.
  const { data, error } = await list.order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).range((page - 1) * PER_PAGE, page * PER_PAGE);
  if (error) throw new Error("Could not load your payments");
  const payments = (data as Movement[]).slice(0, PER_PAGE), more = data.length > PER_PAGE;
  const link = (n: number) => `/spending?${new URLSearchParams({ ...(q && { q }), ...(budget && { budget: budget.id }), ...(n > 1 && { page: String(n) }) })}`;

  const spentToday = m.thisWeek.filter((s) => s.day === today).reduce((n, s) => n + s.cents, 0);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).filter((d) => d >= m.openedOn).map((day) => ({ day, cents: m.spends.filter((s) => s.day === day).reduce((n, s) => n + s.cents, 0) }));
  const biggest = days.reduce((a, b) => (b.cents > a.cents ? b : a));
  const unfiled = m.thisWeek.filter((s) => !s.categoryId).reduce((n, s) => n + s.cents, 0);
  const goes = [...budgets.map((b) => ({ name: b.name, cents: b.spentCents, color: `var(--${b.color})` })), { name: "No budget", cents: unfiled, color: "var(--ink-soft)" }].filter((g) => g.cents > 0).sort((a, b) => b.cents - a.cents);
  const usual = nextToUsual(m.spends, m.weeks, today, m.payday);
  const gap = usual ? usual.nowCents - usual.usualCents : 0;
  const choices = budgets.map(({ id, name, icon, color }) => ({ id, name, icon, color }));

  return (
    <>
      <PageHead
        title={m.spentCents ? `${euro(m.spentCents)} spent this week.` : "Nothing spent this week."}
        remark={goes[0] ? (goes[0].cents * 2 > m.spentCents ? `Most of it on ${goes[0].name.toLowerCase()}.` : `${goes[0].name} leads so far.`) : "A quiet start."}
        facts={[<><b>{euro(spentToday)}</b> today</>, <>About <b>{euroRound(m.spentCents / (daysBetween(m.week, today) + 1))}</b> a day</>, <>Counting since <b>{weekdayName(m.week)}</b></>]}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Add spending" icon={Plus} tone="umber"><QuickAdd choices={choices} today={today} since={m.openedOn} /></Card>
        <Card title="Day by day" icon={ChartColumn} tone="burgundy" className="lg:col-span-2" badge={<Badge>{plural(days.filter((d) => d.cents === 0).length, "day")} at €0</Badge>}>
          <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-2">
            <DotNumber value={euroRound(biggest.cents)} className="h-11" />
            <p className="text-soft">{biggest.cents ? <>on your biggest day,<br />{biggest.day === today ? "today" : longDay(biggest.day)}</> : "so far"}</p>
          </div>
          <div className="mt-auto">
            <Bars label={`Spending on each of the last ${days.length} days. The most was ${euro(biggest.cents)}, on ${longDay(biggest.day)}.`}
              bars={days.map((d) => ({ key: d.day, name: String(Number(d.day.slice(8))), title: shortDay(d.day), cents: d.cents, strong: d.day >= m.week }))} />
          </div>
          <p className="small mt-3 text-soft">Bright bars are this week.</p>
        </Card>
        <Card title="Next to usual" icon={Gauge} tone="midnight" badge={usual && <Badge good={gap <= 0}>{gap > 0 ? "Above usual" : "Below usual"}</Badge>}>
          {usual ? (
            <>
              <DotNumber value={euroRound(Math.abs(gap))} className="h-11 self-start" />
              <p className="mb-8 mt-3 text-soft">{gap > 0 ? "more" : "less"} than usual by {weekdayName(today)}</p>
              <div className="mt-auto"><Compare color="var(--coin)" rows={[{ name: "Usually", text: euro(usual.usualCents), value: usual.usualCents }, { name: "So far", text: euro(usual.nowCents), value: usual.nowCents }]} /></div>
            </>
          ) : <Learning weeks={m.weeks.length} />}
        </Card>

        <Card title="All payments" icon={ReceiptText} className="lg:col-span-3">
          <form action="/spending" className="mb-4 grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_12rem_auto]">
            <input type="search" name="q" defaultValue={q} maxLength={60} aria-label="Search payments by name" placeholder="Search by name" className="field" />
            <select name="budget" defaultValue={budget?.id ?? ""} aria-label="Show one budget" className="field max-sm:order-last max-sm:col-span-2">
              <option value="">Every budget</option>{budgets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button className="button button-quiet"><Search aria-hidden size={17} />Search</button>
          </form>
          {payments.length === 0 ? (
            q || budget || page > 1
              ? <Empty title="No payments match." action={<Link href="/spending" className="button button-quiet">Show all</Link>}>Try a shorter word, or look in every budget.</Empty>
              : <Empty title="No payments yet.">Add the first one above. Write it the way you’d say it: coffee 4.50.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {payments.map((t) => {
                const b = budgets.find((x) => x.id === t.category_id);
                return (
                  <li key={t.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[auto_1fr_9rem_6rem_auto]">
                    <ItemIcon icon={b?.icon} color={b?.color} />
                    <div className="min-w-0"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{dayLabel(t.occurred_on, today)}</p></div>
                    <div className="max-sm:col-span-2 max-sm:col-start-1 max-sm:row-start-2"><CategorySelect payment={t.id} value={t.category_id ?? ""} label={t.label} choices={choices} /></div>
                    <p className="text-right font-semibold">{euro(-t.delta_cents)}</p>
                    <div className="flex justify-end">
                      <EditSheet title="Edit payment" name={t.label}>
                        <ActionForm action={editSpending} hidden={{ id: t.id }} submit="Save">
                          <Field label="Name" name="label" defaultValue={t.label} maxLength={120} required />
                          <Amount label="Amount" name="amount" defaultValue={amountText(-t.delta_cents)} required />
                          <Select label="Budget" name="category" defaultValue={t.category_id ?? ""} options={[["", "No budget"], ...choices.map((c): [string, string] => [c.id, c.name])]} />
                          <Field label="Day" name="day" type="date" defaultValue={t.occurred_on} min={m.openedOn} max={today} required />
                        </ActionForm>
                      </EditSheet>
                      <RemoveMovement id={t.id} label={`Delete ${t.label}`} ask={`Delete ${t.label}, ${euro(-t.delta_cents)}? The money goes back into your balance.`} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {(page > 1 || more) && (
            <nav aria-label="Pages of payments" className="mt-4 flex justify-between gap-3">
              {page > 1 ? <Link href={link(page - 1)} className="button button-quiet">Newer</Link> : <span />}
              {more && <Link href={link(page + 1)} className="button button-quiet">Older</Link>}
            </nav>
          )}
        </Card>
        <Card title="Where it goes" icon={ChartPie} className="self-start" badge={<Badge>This week</Badge>}>
          {goes.length ? <Split parts={goes} label={`This week’s spending by budget. ${goes[0].name} is the largest.`} /> : <Empty title="Nothing to split yet." />}
        </Card>
      </div>
    </>
  );
}

function Learning({ weeks }: { weeks: number }) {
  const left = WEEKS_NEEDED - weeks;
  return <Empty title="Still learning your usual.">After {plural(left, "more full week")} of records, this shows whether you’re spending more or less than you normally do.</Empty>;
}
