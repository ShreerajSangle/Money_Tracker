"use client";

import { useState } from "react";
import { setAmount } from "@/app/actions/money";
import type { Day } from "@/lib/money/dates";
import { addDays, addMonths } from "@/lib/money/dates";
import { monthYear, plural } from "@/lib/money/format";
import { paydaysToGoal, payOff } from "@/lib/money/plan";
import { useMoney } from "./currency";
import { ActionForm } from "./action-form";
import { Compare } from "./charts";
import { DotNumber } from "./dot-number";
import { Select, Slide } from "./money-fields";

export function SaveMore({ goals, from, step }: { from: Day; step: "payday" | "week"; goals: { id: string; name: string; leftCents: number; weeklyCents: number }[] }) {
  const { money } = useMoney();
  const [id, setId] = useState(goals[0].id);
  const goal = goals.find((g) => g.id === id) ?? goals[0];
  const now = paydaysToGoal(goal.leftCents, goal.weeklyCents);
  const when = (n: number) => monthYear(addDays(from, 7 * (n - 1)));
  return (
    <div className="flex flex-1 flex-col gap-3">
      <Select label="Goal" value={goal.id} onChange={(e) => setId(e.target.value)} options={goals.map((g) => [g.id, g.name])} />
      <Slide label="Extra each week" max={5000} step={500} start={1000} text={(c) => `${money(c)} more a week`}>
        {(extra) => {
          const later = paydaysToGoal(goal.leftCents, goal.weeklyCents + extra)!;
          return (
            <>
              <div className="order-first flex items-end gap-3"><DotNumber value={now === null ? String(later) : String(now - later)} className="h-11 shrink-0" /><p className="text-soft">{now === null ? `${step}s to go,` : `${step}s sooner,`}<br />with {money(extra)} more a week</p></div>
              <Compare color="var(--good)" rows={[{ name: "Now", text: now === null ? `Never, at ${money(0)} a week` : when(now), value: now ?? later * 2 }, { name: `With ${money(extra)} more`, text: when(later), value: later }]} />
              <ActionForm action={() => setAmount("goals", goal.id, goal.weeklyCents + extra)} className="mt-auto grid gap-2" submit={`Save ${money(goal.weeklyCents + extra)} a week`} />
            </>
          );
        }}
      </Slide>
    </div>
  );
}

export function PayMore({ debts }: { debts: { id: string; name: string; owedCents: number; paymentCents: number; rate: number; cadence: "weekly" | "monthly"; next: Day }[] }) {
  const { money, moneyRound } = useMoney();
  const [id, setId] = useState(debts[0].id);
  const debt = debts.find((d) => d.id === id) ?? debts[0];
  const now = payOff(debt.owedCents, debt.paymentCents, debt.rate, debt.cadence);
  const when = (n: number) => monthYear(debt.cadence === "weekly" ? addDays(debt.next, 7 * (n - 1)) : addMonths(debt.next, n - 1));
  return (
    <div className="flex flex-1 flex-col gap-3">
      <Select label="Debt" value={debt.id} onChange={(e) => setId(e.target.value)} options={debts.map((d) => [d.id, d.name])} />
      <Slide label="Extra each payment" max={20000} step={500} start={3000} text={(c) => `${money(c)} more each time`}>
        {(extra) => {
          const later = payOff(debt.owedCents, debt.paymentCents + extra, debt.rate, debt.cadence);
          const saved = now && later ? now.interestCents - later.interestCents : null;
          return (
            <>
              <div className="order-first flex items-end gap-3">
                <DotNumber value={saved ? moneyRound(saved) : String(now && later ? now.payments - later.payments : later?.payments ?? 0)} className="h-11 shrink-0" />
                <p className="text-soft">{saved ? "less interest," : now ? "payments fewer," : later ? "payments to go," : "even then, it won’t shrink,"}<br />with {money(extra)} more</p>
              </div>
              <Compare color="var(--good)" rows={[
                { name: "Now", text: now ? when(now.payments) : "Not shrinking", value: now?.payments ?? (later?.payments ?? 1) * 2 },
                { name: `With ${money(extra)} more`, text: later ? when(later.payments) : "Not shrinking", value: later?.payments ?? 1 },
              ]} />
              {now && later && <p className="small text-soft">{plural(now.payments, "payment")} become {later.payments}.</p>}
              <ActionForm action={() => setAmount("debts", debt.id, debt.paymentCents + extra)} className="mt-auto grid gap-2" submit={`Pay ${money(debt.paymentCents + extra)} each time`} />
            </>
          );
        }}
      </Slide>
    </div>
  );
}
