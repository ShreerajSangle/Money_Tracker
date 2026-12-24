import { ArrowLeftRight, CalendarDays, ChartLine, Flame, Plus, WalletCards, Wallet } from "lucide-react";
import Link from "next/link";
import { saveBudget } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, LineChart, Split } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, Stepper } from "@/components/money-fields";
import { MoveMoney } from "@/components/move-money";
import { PageHead } from "@/components/page-head";
import { Water } from "@/components/water";
import { addDays, daysBetween } from "@/lib/money/dates";
import { amountText, euro, euroRound, percent, plural, shortDay } from "@/lib/money/format";
import { subscriptionCost } from "@/lib/money/habits";
import { loadMoney } from "@/lib/money/load";

export const metadata = { title: "Budgets" };

function BudgetForm({ budget }: { budget?: { id: string; name: string; weeklyCents: number; icon: string } }) {
  return (
    <ActionForm action={saveBudget} hidden={{ id: budget?.id ?? "" }} submit={budget ? "Save" : "Add budget"}>
      <Field label="Name" name="name" defaultValue={budget?.name} maxLength={40} placeholder="Food" autoComplete="off" required />
      <Amount label="Limit each week" name="amount" defaultValue={budget && amountText(budget.weeklyCents)} placeholder="80" required />
      <IconPicker value={budget?.icon ?? "bag"} />
    </ActionForm>
  );
}

export default async function Page() {
  const m = await loadMoney("/budgets");
  const { budgets, today, week, limitCents } = m;
  const add = <Sheet title="Add a budget" trigger={<><Plus aria-hidden size={18} />Add a budget</>}><BudgetForm /></Sheet>;
  if (budgets.length === 0) {
    return (
      <>
        <PageHead title="No budgets yet." remark="Start with one." />
        <Card title="Your first budget" icon={WalletCards} className="max-w-xl"><Empty title="Pick something you spend on every week." action={add}>Food is a good first one. Set a weekly limit and see how much is left as you go.</Empty></Card>
      </>
    );
  }

  // Money in no budget doesn't count against any, so it is left out here.
  const filed = m.thisWeek.filter((s) => s.categoryId);
  const spentCents = filed.reduce((n, s) => n + s.cents, 0), leftCents = limitCents - spentCents;
  const gone = daysBetween(week, today) + 1;
  const running = Array.from({ length: gone }, (_, i) => addDays(week, i)).map((day) => ({ day, cents: filed.filter((s) => s.day <= day).reduce((n, s) => n + s.cents, 0) }));
  const paceCents = Math.round((spentCents / gone) * 7), end = addDays(week, 6);
  const plan = Array.from({ length: 7 }, (_, i) => ({ day: addDays(week, i), cents: Math.round((limitCents * (i + 1)) / 7) }));
  const ahead = plan.slice(gone - 1).map((p, i, list) => ({ day: p.day, cents: list.length > 1 ? Math.round(spentCents + ((paceCents - spentCents) * i) / (list.length - 1)) : spentCents }));
  const spare = limitCents - paceCents;
  const tight = [...budgets].filter((b) => b.limitCents > 0).sort((a, b) => b.spentCents / b.limitCents - a.spentCents / a.limitCents)[0];
  const tightLeft = tight ? tight.limitCents - tight.spentCents : 0;

  const pay = m.settings.typical_pay_cents;
  const perWeek = (list: { cents: number; cadence: "weekly" | "monthly" | "yearly" }[]) => Math.round(subscriptionCost(list).yearCents / 52);
  const billsWeek = perWeek(m.bills), debtsWeek = perWeek(m.debts), goalsWeek = m.goals.reduce((n, g) => n + (g.savedCents < g.targetCents ? g.weeklyCents : 0), 0), limitsWeek = budgets.reduce((n, b) => n + b.weeklyCents, 0);
  const free = pay - billsWeek - debtsWeek - goalsWeek - limitsWeek;

  return (
    <>
      <PageHead
        title={leftCents >= 0 ? `${euro(leftCents)} left in your budgets.` : `${euro(-leftCents)} over your budgets.`}
        remark={tight && tight.spentCents >= tight.limitCents * 0.8 ? `Go easy on ${tight.name.toLowerCase()}.` : "Plenty of room."}
        facts={[<><b>{percent(spentCents, limitCents)}%</b> used</>, <><b>{percent(gone, 7)}%</b> of the week gone</>, <>Starts again in <b>{plural(m.safe.days, "day")}</b></>]}
        action={add}
      />
      <div className="grid gap-5 lg:grid-cols-4">
        <Card title="Each day" icon={CalendarDays} tone="midnight" className="min-h-72" badge={<Badge good={spare >= 0}>{spare >= 0 ? "On track" : "Slow down"}</Badge>}>
          <Water level={limitCents ? (leftCents / limitCents) * 0.6 : 0} />
          <DotNumber value={euroRound(Math.max(0, leftCents) / m.safe.days)} className="h-11 self-start" />
          <p className="mt-3">a day keeps you in budget</p>
          <p className="small mt-auto pt-8">This counts your limits only. <Link href="/" className="underline underline-offset-4">Safe to spend</Link> also counts bills, goals and your cushion.</p>
        </Card>
        <Card title="Your pace" icon={ChartLine} tone="burgundy" className="lg:col-span-2" badge={<Badge good={spare >= 0}>{euro(Math.abs(spare))} {spare >= 0 ? "to spare" : "over"}</Badge>}>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={euroRound(paceCents)} className="h-11" /><p className="text-soft">spent by {shortDay(end)}<br />if you keep this pace</p></div>
          <LineChart past={running} ahead={ahead} plan={plan} mark={{ point: running.at(-1)!, text: `Today ${euro(spentCents)}, plan ${euro(plan[gone - 1].cents)}` }}
            label={`You’ve spent ${euro(spentCents)}. An even pace would be ${euro(plan[gone - 1].cents)} by today.`} from={shortDay(week)} to={shortDay(end)} />
          <p className="small mt-2 text-soft">The thin line is an even pace to {euro(limitCents)}.</p>
        </Card>
        {tight && (
          <Card title={tight.name} icon={Flame} tone="umber" badge={<Badge>{percent(tight.spentCents, tight.limitCents)}% used</Badge>}>
            <DotNumber value={euroRound(Math.abs(tightLeft))} className="h-11 self-start" />
            <p className="mb-6 mt-3 text-soft">{tightLeft >= 0 ? "left" : "over"}, of {euro(tight.limitCents)}</p>
            <div className="mt-auto grid gap-3">
              <p className="flex justify-between"><span>Budget used</span><span className="font-semibold">{euro(tight.spentCents)}</span></p><Bar value={tight.spentCents} of={tight.limitCents} color="var(--coin)" label="Budget used" />
              <p className="flex justify-between"><span>Week gone</span><span className="font-semibold">{gone} of 7 days</span></p><Bar value={gone} of={7} label="Week gone" />
            </div>
          </Card>
        )}
        <Card title="All budgets" icon={WalletCards} className="lg:col-span-2" badge={<Badge>{euro(limitsWeek)} a week</Badge>}>
          <ul className="grid gap-x-8 xl:grid-cols-2">
            {budgets.map((b) => (
              <li key={b.id} className="border-b border-line py-3">
                <div className="mb-2 flex items-center gap-2">
                  <ItemIcon icon={b.icon} color={b.color} />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{b.name}</p><p className={`small ${b.spentCents > b.limitCents ? "font-semibold text-alert" : "text-soft"}`}>{b.spentCents > b.limitCents ? `${euro(b.spentCents - b.limitCents)} over` : `${euro(b.limitCents - b.spentCents)} left`}{b.limitCents !== b.weeklyCents && `, with ${euro(Math.abs(b.limitCents - b.weeklyCents))} moved ${b.limitCents > b.weeklyCents ? "in" : "out"}`}</p></div>
                  <EditSheet title="Edit budget" name={b.name} remove={{ table: "categories", id: b.id, ask: `Delete the ${b.name} budget? Its payments stay, without a budget.` }}><BudgetForm budget={b} /></EditSheet>
                </div>
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1"><Bar value={b.spentCents} of={b.limitCents} color={`var(--${b.color})`} label={b.name} /></div>
                  <Stepper table="categories" id={b.id} name={b.name} cents={b.weeklyCents} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Move money" icon={ArrowLeftRight} tone="moss">
          {budgets.length > 1 ? <MoveMoney key={budgets.map((b) => b.limitCents).join()} budgets={budgets.map((b) => ({ id: b.id, name: b.name, freeCents: Math.max(0, b.limitCents - b.spentCents) }))} /> : <Empty title="This needs two budgets.">Add another, and you can lend money between them for a week.</Empty>}
        </Card>
        <Card title="A typical pay" icon={Wallet} className="self-start" badge={pay > 0 && <Badge>{euro(pay)}</Badge>}>
          {pay > 0 ? (
            <>
              <Split label={`How a typical week’s pay is shared out. ${free >= 0 ? `${euro(free)} is free.` : `It is ${euro(-free)} too little.`}`}
                parts={[{ name: "Bills", cents: billsWeek, color: "var(--burgundy)" }, { name: "Budgets", cents: limitsWeek, color: "var(--champagne)" }, { name: "Goals", cents: goalsWeek, color: "var(--moss)" }, { name: "Debts", cents: debtsWeek, color: "var(--midnight)" }, ...(free > 0 ? [{ name: "Free", cents: free, color: "var(--well)" }] : [])]} />
              {free < 0 && <p className="mt-4 font-medium text-alert">That’s {euro(-free)} more than a typical week’s pay.</p>}
              <p className="small mt-4 text-soft">Bills and debts are averaged over the year.</p>
            </>
          ) : <Empty title="No typical pay set." action={<Link href="/account" className="button button-quiet">Set it</Link>}>Add it to see how a week’s pay is shared out.</Empty>}
        </Card>
      </div>
    </>
  );
}
