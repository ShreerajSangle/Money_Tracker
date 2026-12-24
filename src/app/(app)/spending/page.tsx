import { ChartColumn, ChartPie, FileUp, Gauge, HandCoins, Paperclip, Plus, ReceiptText, Search, Undo2 } from "lucide-react";
import Link from "next/link";
import { editRefund, editSpending, recordRepayment, removeReceipt } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bars, Compare, dayLabel, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, CategorySelect, EditSheet, QuickAdd, RemoveMovement, Select, SharedAmount } from "@/components/money-fields";
import { budgetOptions } from "@/components/options";
import { PageHead } from "@/components/page-head";
import { ReceiptField } from "@/components/receipt-field";
import { AddFiles } from "@/components/add-files";
import { BudgetSuggestion, PaymentWarnings, ReviewCard } from "@/components/review";
import { addDays, addMonths, daysBetween } from "@/lib/money/dates";
import { amountText, longDay, monthName, plural, shortDay, weekdayName } from "@/lib/money/format";
import { nextToUsual, WEEKS_NEEDED } from "@/lib/money/habits";
import { loadMoney, movementColumns, type Movement } from "@/lib/money/load";
import { scaleParts } from "@/lib/money/plan";
import { checkPayment } from "@/lib/smart/checks";
import { categoryName } from "@/lib/smart/entry";
import { knownFor, loadReview } from "@/lib/smart/review";
import { photosFor } from "@/lib/smart/suggest";

export const metadata = { title: "Spending" };
const PER_PAGE = 25;

export default async function Page({ searchParams }: PageProps<"/spending">) {
  const [m, query] = await Promise.all([loadMoney("/spending"), searchParams]);
  const { money, moneyRound } = m;
  const { today, budgets } = m, monthly = query.view === "month", per = monthly ? "month" : "week", start = monthly ? m.month : m.week;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 60) : "";
  const budget = budgets.find((b) => b.id === query.budget);
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);

  let list = m.db.from("transactions").select(movementColumns).in("kind", ["spending", "refund"]);
  if (q) list = list.ilike("label", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  if (budget) list = list.ilike("filed_under", `%${budget.id}%`);
  if (monthly) list = list.gte("occurred_on", m.month);
  // One extra row says whether there is another page.
  const { data, error } = await list.order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).range((page - 1) * PER_PAGE, page * PER_PAGE);
  if (error) throw new Error("Could not load your payments");
  // What looks wrong among the last ten weeks of payments and pay, so it can be shown on its own.
  const [review, recently] = await Promise.all([loadReview(m), knownFor(m)]);
  const flagged = m.recent.filter((t) => checkPayment(t, recently).length > 0), look = query.look === "1" && flagged.length > 0;
  const payments = look ? flagged : (data as Movement[]).slice(0, PER_PAGE), more = !look && data.length > PER_PAGE;
  const known = await knownFor(m, payments.at(-1)?.occurred_on ?? null);
  // Whether each shared payment on this page was paid in full by this person.
  const sharedIds = payments.filter((t) => t.total_cents !== null).map((t) => t.id);
  const lent = sharedIds.length ? await m.db.from("transactions").select("shared_id").eq("kind", "lent").in("shared_id", sharedIds) : null;
  if (lent?.error) throw new Error("Could not load your payments");
  const paidAll = new Set(lent?.data?.map((l) => l.shared_id));
  const link = (n: number) => `/spending?${new URLSearchParams({ ...(monthly && { view: "month" }), ...(q && { q }), ...(budget && { budget: budget.id }), ...(n > 1 && { page: String(n) }) })}`;

  const during = monthly ? m.thisMonth : m.thisWeek, spentCents = during.reduce((n, s) => n + s.cents, 0);
  const billCents = m.recent.filter((t) => t.kind === "bill" && t.occurred_on >= start).reduce((n, t) => n - t.delta_cents, 0);
  const spentToday = m.thisWeek.filter((s) => s.day === today).reduce((n, s) => n + s.cents, 0);
  const shown = monthly ? daysBetween(m.month, today) + 1 : 14;
  const days = Array.from({ length: shown }, (_, i) => addDays(today, i - shown + 1)).filter((d) => d >= m.openedOn).map((day) => ({ day, cents: m.spends.filter((s) => s.day === day).reduce((n, s) => n + s.cents, 0) }));
  const biggest = days.reduce((a, b) => (b.cents > a.cents ? b : a));
  const unfiled = during.filter((s) => !s.categoryId).reduce((n, s) => n + s.cents, 0);
  const goes = [...budgets.map((b) => ({ name: b.name, cents: during.filter((s) => s.categoryId === b.id).reduce((n, s) => n + s.cents, 0), color: `var(--${b.color})` })), { name: "No budget", cents: unfiled, color: "var(--ink-soft)" }].filter((g) => g.cents > 0).sort((a, b) => b.cents - a.cents);
  // A week is compared with a usual week. A month is compared with the same days of last month.
  const lastMonth = addMonths(m.month, -1), sameDay = [addDays(lastMonth, daysBetween(m.month, today)), addDays(m.month, -1)].sort()[0];
  const usual = !monthly ? nextToUsual(m.spends, m.weeks, today, m.weekday)
    : m.openedOn <= lastMonth ? { nowCents: spentCents, usualCents: m.spends.filter((s) => s.day >= lastMonth && s.day <= sameDay).reduce((n, s) => n + s.cents, 0) } : null;
  const gap = usual ? usual.nowCents - usual.usualCents : 0;
  const repaid = m.recent.filter((t) => t.kind === "repaid" && t.occurred_on >= m.month).slice(0, 4);
  const choices = budgets.map(({ id, name, icon, color }) => ({ id, name, icon, color }));

  return (
    <>
      <PageHead today={today}
        title={spentCents ? `${money(spentCents)} spent this ${per}.` : `Nothing spent this ${per}.`}
        remark={goes[0] ? (goes[0].cents * 2 > spentCents ? `Most of it on ${goes[0].name.toLowerCase()}.` : `${goes[0].name} leads so far.`) : "A quiet start."}
        facts={[<><b>{money(spentToday)}</b> today</>, <>About <b>{moneyRound(spentCents / (daysBetween([start, m.openedOn].sort().at(-1)!, today) + 1))}</b> a day</>, <>Counting since <b>{monthly ? shortDay(start) : weekdayName(start)}</b></>, ...(billCents ? [<><b>{money(billCents)}</b> of bills paid, <b>{money(spentCents + billCents)}</b> in all</>] : [])]}
        action={(
          <nav aria-label="Week or month" className="flex gap-1.5">
            <Link href="/spending" scroll={false} className="chip" aria-current={!monthly}>This week</Link>
            <Link href="/spending?view=month" scroll={false} className="chip" aria-current={monthly}>This month</Link>
          </nav>
        )}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <ReviewCard m={m} review={review} />
        <Card title="Add spending" icon={Plus} tone="umber"><QuickAdd choices={choices} today={today} since={m.openedOn} lastPeople={m.lastPeople} />
          <div className="mt-3"><Sheet title="Add photos or a statement" label="Add photos or a statement" className="button button-quiet w-full" trigger={<><FileUp aria-hidden size={18} />Photos, statement</>}><AddFiles photos={photosFor(m.settings.smart_since)} /></Sheet></div>
        </Card>
        <Card title="Day by day" icon={ChartColumn} tone="burgundy" className="lg:col-span-2" badge={<Badge>{plural(days.filter((d) => d.cents === 0).length, "day")} at {money(0)}</Badge>}>
          <div className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-2">
            <DotNumber value={moneyRound(biggest.cents)} className="h-11" />
            <p className="text-soft">{biggest.cents ? <>on your biggest day,<br />{biggest.day === today ? "today" : longDay(biggest.day)}</> : "so far"}</p>
          </div>
          <div className="mt-auto">
            <Bars money={money} label={`Spending on each of the last ${days.length} days. The most was ${money(biggest.cents)}, on ${longDay(biggest.day)}.`}
              bars={days.map((d) => ({ key: d.day, name: monthly && Number(d.day.slice(8)) % 5 && d.day !== m.month ? "" : String(Number(d.day.slice(8))), title: shortDay(d.day), cents: d.cents, strong: d.day >= m.week }))} />
          </div>
          {days.some((d) => d.day < m.week) && <p className="small mt-3 text-soft">Bright bars are this week.</p>}
        </Card>
        <Card title={monthly ? "Next to last month" : "Next to usual"} icon={Gauge} tone="midnight" badge={usual && <Badge good={gap <= 0}>{monthly ? (gap > 0 ? "Higher" : "Lower") : gap > 0 ? "Above usual" : "Below usual"}</Badge>}>
          {usual ? (
            <>
              <DotNumber value={moneyRound(Math.abs(gap))} className="h-11 self-start" />
              <p className="mb-8 mt-3 text-soft">{gap > 0 ? "more" : "less"} than {monthly ? `by ${shortDay(sameDay)}` : `usual by ${weekdayName(today)}`}</p>
              <div className="mt-auto"><Compare color="var(--coin)" rows={[{ name: monthly ? monthName(lastMonth) : "Usually", text: money(usual.usualCents), value: usual.usualCents }, { name: "So far", text: money(usual.nowCents), value: usual.nowCents }]} /></div>
            </>
          ) : monthly ? <Empty title="Nothing to compare yet.">After one full month of records, this shows whether you’re spending more or less than the month before.</Empty> : <Learning weeks={m.weeks.length} />}
        </Card>

        {(m.owed.length > 0 || repaid.length > 0) && (
          <Card title="Owed to you" icon={HandCoins} tone="moss" className="lg:col-span-4" badge={<Badge>{money(m.owed.reduce((n, o) => n + o.owed_cents, 0))}</Badge>}>
            <ul className="grid gap-x-10 md:grid-cols-2">
              {m.owed.map((o) => (
                <li key={o.shared_id} className="flex items-center gap-3 border-b border-line py-2">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{o.label}</p><p className="small text-soft">{money(o.owed_cents)} still owed, of {money(o.total_cents)} on {shortDay(o.occurred_on)}</p></div>
                  <Sheet title={`Paid back for ${o.label}`} label={`Record money back for ${o.label}`} className="button button-quiet" trigger="Paid back">
                    <ActionForm action={recordRepayment} hidden={{ id: o.shared_id }} submit="Record it"><Amount label="How much came back" name="amount" defaultValue={amountText(o.owed_cents)} hint="It returns to your balance. It isn’t counted as income." required /></ActionForm>
                  </Sheet>
                </li>
              ))}
              {repaid.map((t) => (
                <li key={t.id} className="flex items-center gap-3 border-b border-line py-2">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{money(t.delta_cents)} paid back, {dayLabel(t.occurred_on, today)}</p></div>
                  <RemoveMovement id={t.id} label={`Undo ${money(t.delta_cents)} back for ${t.label}`}><Undo2 aria-hidden size={18} /></RemoveMovement>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title={monthly ? `${monthName(today)}’s payments` : "All payments"} icon={ReceiptText} className="lg:col-span-3" badge={flagged.length > 0 && <Link href={look ? "/spending" : "/spending?look=1"} scroll={false} className="chip small" aria-current={look}>{look ? "Show all" : `Check ${flagged.length}`}</Link>}>
          <form action="/spending" className="mb-4 grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_12rem_auto]">
            {monthly && <input type="hidden" name="view" value="month" />}
            <input type="search" name="q" defaultValue={q} maxLength={60} aria-label="Search payments by name" placeholder="Search by name" className="field" />
            <select name="budget" defaultValue={budget?.id ?? ""} aria-label="Show one budget" className="field max-sm:order-last max-sm:col-span-2">
              <option value="">Every budget</option>{budgets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button className="button button-quiet"><Search aria-hidden size={17} />Search</button>
          </form>
          {payments.length === 0 ? (
            q || budget || page > 1
              ? <Empty title="No payments match." action={<Link href={monthly ? "/spending?view=month" : "/spending"} className="button button-quiet">Show all</Link>}>Try a shorter word, or look in every budget.</Empty>
              : <Empty title="No payments yet.">Add the first one above. Write it the way you’d say it: coffee 4.50.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {payments.map((t) => {
                const b = budgets.find((x) => x.id === t.category_id), warnings = checkPayment(t, known), idea = review.typed.get(t.id);
                if (t.kind === "income") return (
                  <li key={t.id} className="grid gap-2 py-2">
                    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3"><ItemIcon icon="circle" /><div className="min-w-0"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{dayLabel(t.occurred_on, today)}, money in</p></div><p className="font-semibold">+{money(t.delta_cents)}</p></div>
                    <PaymentWarnings id={t.id} name={t.label} warnings={warnings} />
                  </li>
                );
                const editor = t.kind === "refund" ? (
                  <ActionForm action={editRefund} hidden={{ id: t.id }} submit="Save">
                    <Field label="Name" name="label" defaultValue={t.label} maxLength={120} required />
                    <Amount label="Amount" name="amount" defaultValue={amountText(t.delta_cents)} required />
                    <Select label="Budget it comes off" name="category" defaultValue={t.category_id ?? ""} options={budgetOptions(choices)} />
                    <Field label="Day" name="day" type="date" defaultValue={t.occurred_on} min={m.openedOn} max={today} required />
                  </ActionForm>
                ) : (
                  <ActionForm action={editSpending} hidden={{ id: t.id }} submit="Save">
                    <Field label="Name" name="label" defaultValue={t.label} maxLength={120} required />
                    <SharedAmount kind="spending" defaultValue={amountText(t.total_cents ?? -t.delta_cents)} now={t.total_cents !== null ? { people: t.people, shareCents: -t.delta_cents, paidAll: paidAll.has(t.id) } : undefined} lastPeople={m.lastPeople}
                      budget={{ value: t.category_id ?? "", parts: t.parts && scaleParts(t.parts, t.total_cents ?? -t.delta_cents), options: budgetOptions(choices) }} />
                    <Field label="Day" name="day" type="date" defaultValue={t.occurred_on} min={m.openedOn} max={today} required />
                    <ReceiptField label={t.receipt_path ? "Replace the photo or PDF" : undefined} />
                  </ActionForm>
                );
                return (
                  <li key={t.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[auto_1fr_9rem_5.5rem_auto]">
                    <ItemIcon icon={b?.icon} color={b?.color} />
                    <div className="min-w-0"><p className="truncate font-medium">{t.label}</p><p className="small text-soft">{dayLabel(t.occurred_on, today)}{t.kind === "refund" && ", refund"}{t.total_cents !== null && `, your share of ${money(t.total_cents)}`}</p></div>
                    <div className="max-sm:col-span-2 max-sm:col-start-1 max-sm:row-start-2"><CategorySelect payment={t.id} value={t.category_id ?? ""} label={t.label} choices={choices} split={!!t.parts} /></div>
                    <p className="text-right font-semibold">{t.kind === "refund" ? `+${money(t.delta_cents)}` : money(-t.delta_cents)}</p>
                    <div className="flex justify-end sm:min-w-33">
                      {t.receipt_path && <a href={`/receipts/${t.id}`} target="_blank" rel="noreferrer" className="icon-button" aria-label={`Receipt for ${t.label}`}><Paperclip aria-hidden size={16} /></a>}
                      <EditSheet title="Edit payment" name={t.label}>
                        {editor}
                        {t.receipt_path && <ActionForm action={removeReceipt} hidden={{ id: t.id }} ask="Delete this photo or PDF? The payment stays." className="mt-3 grid gap-2" submit="Delete the photo or PDF" buttonClass="button button-quiet" />}
                      </EditSheet>
                      <RemoveMovement id={t.id} label={`Delete ${t.label}`} ask={t.kind === "refund" ? `Delete this ${money(t.delta_cents)} refund from ${t.label}? It comes off your balance.` : t.total_cents !== null ? `Delete ${t.label}? Your share, and anything lent or paid back on it, is undone too.` : `Delete ${t.label}, ${money(-t.delta_cents)}? The money goes back into your balance.`} />
                    </div>
                    {(warnings.length > 0 || idea || t.items) && (
                      <div className="col-span-full grid gap-2 pb-1">
                        <PaymentWarnings id={t.id} name={t.label} warnings={warnings} editor={editor} />
                        {idea && !t.category_id && !t.parts && <BudgetSuggestion draft={idea} name={t.label} budget={categoryName(idea.entry.category, budgets) ?? "this budget"} />}
                        {t.items && (
                          <details className="small"><summary className="min-h-11 cursor-pointer content-center font-medium">{plural(t.items.length, "item")} on the receipt</summary>
                            <ul className="grid grid-cols-1 gap-1 pb-2">{t.items.map((i, n) => <li key={n} className="flex justify-between gap-4"><span className="min-w-0 truncate">{i.name}</span><span>{i.cents === null ? "No price" : money(i.cents)}</span></li>)}</ul></details>
                        )}
                      </div>
                    )}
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
        <Card title="Where it goes" icon={ChartPie} className="self-start" badge={<Badge>This {per}</Badge>}>
          {goes.length ? <Split money={money} parts={goes} label={`This ${per}’s spending by budget. ${goes[0].name} is the largest.`} /> : <Empty title="Nothing to split yet." />}
        </Card>
      </div>
    </>
  );
}

function Learning({ weeks }: { weeks: number }) {
  const left = WEEKS_NEEDED - weeks;
  return <Empty title="Still learning your usual.">After {plural(left, "more full week")} of records, this shows whether you’re spending more or less than you normally do.</Empty>;
}
