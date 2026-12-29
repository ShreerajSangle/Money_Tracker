import { Plus } from "lucide-react";
import { moveToGoal, saveGoal } from "@/app/actions/money";
import { ActionForm, Sheet } from "@/components/action-form";
import { SaveMore } from "@/components/bit-more";
import { Badge, Card, Empty, Fold } from "@/components/card";
import { Bar, LineChart } from "@/components/charts";
import { DotNumber } from "@/components/dot-number";
import { Field } from "@/components/forms";
import { ItemIcon } from "@/components/icons";
import { Amount, EditSheet, IconPicker, Stepper } from "@/components/money-fields";
import { PageHead } from "@/components/page-head";
import { PlanTabs } from "@/components/plan-tabs";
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
      <IconPicker value={goal?.icon ?? "target"} />
    </ActionForm>
  );
}

export default async function Page() {
  const m = await loadMoney("/goals");
  const { money } = m;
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

  const open = goals.map((g) => ({ ...g, leftCents: Math.max(0, g.targetCents - g.savedCents), paydays: paydaysToGoal(g.targetCents - g.savedCents, g.weeklyCents) }));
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
  const way = steps.map((n) => ({ day: n ? reached(n) : today, cents: open.reduce((sum, g) => sum + g.savedCents + Math.min(g.leftCents, g.weeklyCents * n), 0) }));

  return (
    <>
      <PlanTabs here="/goals" />
      <PageHead today={today}
        title={left ? `${money(left)} left to save.` : "Every goal reached."} remark={first ? `${first.name} comes first.` : "Well done."}
        facts={[<><b>{percent(saved, target)}%</b> there</>, <><b>{money(weekly)}</b> planned each week</>, ...(m.safe.goalsCents > 0 ? [<><b>{money(m.safe.goalsCents)}</b> {weeklyPay ? "still to save this week" : "held back until payday"}</>] : []), ...(timed.length && timed.length === unfinished.length ? [<>All reached by <b>{monthYear(reached(longest))}</b></>] : [])]} action={add}
      />
      <div className="screen">
        <Card title="All goals" badge={<Badge>{money(saved)} of {money(target)}</Badge>}>
          <ul className="divide-y divide-line">
            {open.map((g) => {
              const put = Math.min(g.stillToFundCents || 2000, g.leftCents);
              return (
                <li key={g.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    <ItemIcon icon={g.icon} color={g.color} />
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
        <div className="stack">
          <Card title="The way there" badge={longest > 0 && <Badge good>{monthYear(reached(longest))}</Badge>}>
            {longest > 0 ? (
              <>
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2"><DotNumber value={String(longest)} className="h-10" /><p className="text-soft">{longest === 1 ? step : `${step}s`} until<br />the last goal is reached</p></div>
                <LineChart ahead={way} mark={{ point: way.at(-1)!, text: `${monthYear(reached(longest))}, ${money(way.at(-1)!.cents)}` }} label={`Saving ${money(weekly)} a week, the last goal is reached in ${monthYear(reached(longest))}.`} from="Today" to={shortDay(reached(longest))} />
              </>
            ) : <Empty title={left ? "No weekly amount yet." : "Nothing left to save."}>{left ? "Set one on a goal to see when you’ll get there." : "Add another goal whenever you’re ready."}</Empty>}
          </Card>
          {unfinished.length > 0 && (
            <div className="card card-plain">
              <Fold title="Save a bit more" hint="See how much sooner you’d get there">
                <div className="flex flex-col pt-4"><SaveMore goals={unfinished.map(({ id, name, leftCents, weeklyCents }) => ({ id, name, leftCents, weeklyCents }))} from={nextStep} step={step} /></div>
              </Fold>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
