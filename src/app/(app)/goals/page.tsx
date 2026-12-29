import { Plus } from "lucide-react";
import { moveToGoal, saveAllGoals, saveGoal } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { SaveMore } from "@/components/bit-more";
import { Badge, Card, Empty } from "@/components/card";
import { Bar, LineChart } from "@/components/charts";
import { Field } from "@/components/forms";
import { AddToGoal, GoalPicture, GoalReveal } from "@/components/goal-picture";
import { LiveNumber } from "@/components/live";
import { Amount, EditSheet, IconPicker, Stepper } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
import { ReceiptField } from "@/components/receipt-field";
import { RingList } from "@/components/ring";
import { ShowMore } from "@/components/show-more";
import { Quarters, Water } from "@/components/water";
import { addDays } from "@/lib/money/dates";
import { amountText, monthYear, percent, shortDay } from "@/lib/money/format";
import { loadMoney, type Money } from "@/lib/money/load";
import { paydaysToGoal } from "@/lib/money/plan";

export const metadata = { title: "Goals" };
type Goal = Money["goals"][number];

function GoalForm({ goal }: { goal?: Goal }) {
  return (
    <ActionForm action={saveGoal} hidden={{ id: goal?.id ?? "" }} submit={goal ? "Save" : "Add goal"}>
      <Field label="What for" name="name" defaultValue={goal?.name} maxLength={60} placeholder="Lisbon trip" autoComplete="off" required />
      <Amount label="How much" name="target" defaultValue={goal && amountText(goal.targetCents)} placeholder="900" required />
      <Amount label="Each week" name="weekly" defaultValue={goal && amountText(goal.weeklyCents)} placeholder="20" hint="Held back from what you can spend until you save it." />
      <Amount label="Already saved somewhere else" name="already" defaultValue={goal && amountText(goal.alreadySavedCents)} placeholder="0" hint="Only money that isn’t in an account you entered us." />
      <ReceiptField name="picture" photoOnly label={goal?.picture ? "Another photo of it" : "A photo of it"} />
      {goal?.picture && <label className="chip justify-self-start"><input type="checkbox" name="remove-picture" value="1" className="sr-only" />Take the photo off</label>}
      <IconPicker value={goal?.icon ?? "target"} />
    </ActionForm>
  );
}

export default async function Page() {
  const m = await loadMoney("/goals");
  const { money, moneyRound } = m;
  const { goals, today } = m;
  const add = <Sheet title="Add a goal" trigger={<><Plus aria-hidden size={18} />Add a goal</>}><GoalForm /></Sheet>;
  if (goals.length === 0) {
    return (
      <>
        <PlanTabs here="/goals" />
        <PageHead today={today} title="Nothing to save for yet." remark="What would you like?" />
        <Card title="Your first goal" className="max-w-xl"><Empty title="A trip, a laptop, a rainy day." action={add}>Give it an amount and a little each week. We’ll tell you when you’ll get there.</Empty></Card>
      </>
    );
  }

  const open = goals.map((g) => ({ ...g, paydays: paydaysToGoal(g.targetCents - g.savedCents, g.weeklyCents) }));
  const left = open.reduce((n, g) => n + g.leftCents, 0), saved = goals.reduce((n, g) => n + g.savedCents, 0), target = goals.reduce((n, g) => n + g.targetCents, 0);
  const unfinished = open.filter((g) => g.leftCents > 0);
  const timed = unfinished.filter((g) => g.paydays !== null).sort((a, b) => a.paydays! - b.paydays!);
  const first = timed[0] ?? unfinished[0], longest = timed.at(-1)?.paydays ?? 0;
  // Saving is planned by the week. That is also each payday, for people paid weekly.
  const weeklyPay = m.pay.cadence === "weekly", step = weeklyPay ? "payday" : "week", nextStep = addDays(m.week, 7);
  const reached = (n: number) => addDays(nextStep, 7 * (n - 1));
  const weekly = unfinished.reduce((n, g) => n + g.weeklyCents, 0);
  // At most about sixty points, however far away the last goal is.
  const every = Math.max(1, Math.ceil(longest / 60));
  const steps = [...new Set([...Array.from({ length: Math.floor(longest / every) + 1 }, (_, i) => i * every), longest])];
  const totalAt = (n: number) => open.reduce((sum, g) => sum + g.savedCents + Math.min(g.leftCents, g.weeklyCents * n), 0);
  const way = steps.map((n) => ({ day: n ? reached(n) : today, cents: totalAt(n) }));
  const due = open.filter((g) => g.stillToFundCents > 0), dueCents = due.reduce((n, g) => n + g.stillToFundCents, 0), until = weeklyPay ? "this week" : "until payday";
  const firstShare = first ? percent(first.savedCents, first.targetCents) : 0;

  return (
    <>
      <PlanTabs here="/goals" />
      <PageHead today={today}
        title={left ? `${money(left)} left to save.` : "Every goal reached."} remark={first ? `${first.name} comes first.` : "Well done."}
        facts={[<><b>{percent(saved, target)}%</b> there</>, <><b>{money(weekly)}</b> planned each week</>, ...(m.safe.goalsCents > 0 ? [<><b>{money(m.safe.goalsCents)}</b> {weeklyPay ? "still to save this week" : "held back until payday"}</>] : []), ...(timed.length && timed.length === unfinished.length ? [<>All reached by <b>{monthYear(reached(longest))}</b></>] : [])]} action={add}
      />
      <div className="board">
        <Card title="Saved so far" tone="midnight" className="min-h-72 lg:col-span-4" badge={<Badge>{percent(saved, target)}%</Badge>}>
          <Water level={target ? saved / target : 0} /><Quarters />
          <LiveNumber value={moneyRound(saved)} className="h-14 max-w-[75%] self-start" />
          <p className="mt-3">of {money(target)}</p>
          <p className="mt-1 text-soft">{left ? `${money(left)} to go` : "All of it"}</p>
        </Card>
        <Card title="The way there" className="later lg:col-span-8" badge={longest > 0 && <Badge good>{monthYear(reached(longest))}</Badge>} foot={longest > 0 ? "Each picture sits on the day that goal is reached." : undefined}>
          {longest > 0 ? (
            <>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><LiveNumber value={String(longest)} className="h-10" /><p className="text-soft">{longest === 1 ? step : `${step}s`} until<br />the last goal is reached</p></div>
              <LineChart ahead={way} say={(p) => `${p.day === today ? "Today" : `${shortDay(p.day)} ${p.day.slice(0, 4)}`}, ${moneyRound(p.cents)}`} stops={timed.map((g) => ({ key: g.id, point: { day: reached(g.paydays!), cents: totalAt(g.paydays!) }, node: <GoalPicture goal={g} size={18} className="size-9 rounded-full shadow-(--lift) outline-2 outline-raised" /> }))}
                label={`Saving ${money(weekly)} a week, the last goal is reached in ${monthYear(reached(longest))}.`} from="Today" to={shortDay(reached(longest))} />
            </>
          ) : <Empty title={left ? "No weekly amount yet." : "Nothing left to save."}>{left ? "Set one on a goal to see when you’ll get there." : "Add another goal whenever you’re ready."}</Empty>}
        </Card>
        {first && (
          <>
            <Card title="Next goal" className="lg:col-span-4" badge={<Badge>{firstShare}%</Badge>}>
              <GoalReveal goal={first} percent={firstShare} className="aspect-video w-full" />
              <p className="mt-4 text-lg font-medium leading-snug">{first.name}, {money(first.leftCents)} away</p>
              <p className="mb-4 mt-1 text-soft">{first.paydays ? `Ready ${shortDay(reached(first.paydays))}. The colour fills in as you save.` : "The colour fills in as you save."}</p>
              <div className="mt-auto"><AddToGoal id={first.id} name={first.name} cents={Math.min(2000, first.leftCents)} className="button w-full" label={`Put ${money(Math.min(2000, first.leftCents))} towards ${first.name}`} /></div>
            </Card>
            <Card title="Each week" className="lg:col-span-4" badge={<Badge good={!dueCents}>{dueCents ? `${money(dueCents)} to save ${until}` : "Saved for now"}</Badge>}>
              {weekly > 0 ? (
                <RingList className="my-auto" big={moneyRound(weekly)} small="a week" label={`${money(weekly)} planned each week, split between your goals.`} rows={unfinished.filter((g) => g.weeklyCents > 0).map((g) => ({ id: g.id, name: g.name, cents: g.weeklyCents, color: `var(--${g.color})`, text: money(g.weeklyCents) }))} />
              ) : <Empty title="No weekly amounts yet.">Set one on a goal and it’s held back for you each week.</Empty>}
              {dueCents > 0 && <ActionForm action={saveAllGoals} hidden={{ cents: String(dueCents) }} key={dueCents} ask={`Move ${money(dueCents)} to ${due.length === 1 ? due[0].name : `${due.length} goals`} now? It leaves your main account here.`} yes="Save it" className="mt-4 grid gap-2" submit="Save it all now" />}
            </Card>
            <Card title="Save a bit more" className="later lg:col-span-4">
              <SaveMore goals={unfinished.map(({ id, name, leftCents, weeklyCents }) => ({ id, name, leftCents, weeklyCents }))} from={nextStep} step={step} />
            </Card>
          </>
        )}
        <Card title="All goals" className="lg:col-span-12" badge={<Badge>{money(saved)} of {money(target)}</Badge>}>
          <ul className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
            {open.map((g) => {
              const put = Math.min(g.stillToFundCents || 2000, g.leftCents);
              return (
                <li key={g.id} className="border-t border-line py-4">
                  <div className="flex items-center gap-3">
                    <GoalPicture goal={g} size={22} className="size-14 rounded-2xl max-[22rem]:hidden" />
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{g.name}</p><p className="small text-soft">{money(g.savedCents)} of {money(g.targetCents)}, {g.leftCents === 0 ? "reached" : g.paydays === null ? "no weekly amount" : `ready ${shortDay(reached(g.paydays))}${g.paydays > 40 ? ` ${reached(g.paydays).slice(0, 4)}` : ""}`}</p></div>
                    {put > 0 && <ActionForm action={moveToGoal} hidden={{ id: g.id, amount: amountText(put) }} className="grid gap-1" buttonClass="button button-quiet px-4" buttonLabel={`Save ${money(put)} for ${g.name}`} submit={<><Plus aria-hidden size={16} />{money(put)}</>} />}
                    <EditSheet title="Edit goal" name={g.name} remove={{ table: "goals", id: g.id, ask: `Delete ${g.name}? What you moved into it here goes back to your bank balance.` }}>
                      <GoalForm goal={g} />
                      <div className="mt-6 grid gap-5 border-t border-line pt-5">
                        {g.leftCents > 0 && <ActionForm action={moveToGoal} hidden={{ id: g.id }} className="grid gap-3" submit="Save it" buttonClass="button button-quiet"><Amount label="Put in" name="amount" placeholder="20" required /></ActionForm>}
                        {g.savedCents > 0 && <ActionForm action={moveToGoal} hidden={{ id: g.id, out: "1" }} className="grid gap-3" submit="Move back to the bank" buttonClass="button button-quiet"><Amount label="Take out" name="amount" placeholder="20" required /></ActionForm>}
                      </div>
                    </EditSheet>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="min-w-0 flex-1"><Bar value={g.savedCents} of={g.targetCents} color={`var(--${g.color})`} label={g.name} /></div>
                    {g.leftCents > 0 && <div className="flex items-center"><Stepper table="goals" id={g.id} name={g.name} cents={g.weeklyCents} per="week" /><span className="small text-soft">a week</span></div>}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <ShowMore>Show the way there and more</ShowMore>
      </div>
    </>
  );
}
