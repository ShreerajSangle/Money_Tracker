"use client";

import { useState } from "react";
import { moveBudget } from "@/app/actions/money";
import { amountText } from "@/lib/money/format";
import { useMoney } from "./currency";
import { ActionForm } from "./action-form";
import { DotNumber } from "./dot-number";
import { Select, Slide } from "./money-fields";

export function MoveMoney({ budgets, per }: { per: "month" | "year"; budgets: { id: string; name: string; freeCents: number }[] }) {
  const { money } = useMoney();
  const [from, setFrom] = useState(() => budgets.reduce((a, b) => (b.freeCents > a.freeCents ? b : a)).id);
  const [to, setTo] = useState(() => budgets.reduce((a, b) => (b.freeCents < a.freeCents ? b : a)).id);
  const source = budgets.find((b) => b.id === from) ?? budgets[0];
  // Whole units on the slider, so it never offers more than there is.
  const max = Math.floor(source.freeCents / 100) * 100;
  const options = budgets.map((b): [string, string] => [b.id, b.name]);
  return (
    <ActionForm action={moveBudget} className="flex flex-1 flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Select label="From" name="from" value={from} onChange={(e) => setFrom(e.target.value)} options={options} />
        <Select label="To" name="to" value={to} onChange={(e) => setTo(e.target.value)} options={options} />
      </div>
      {max < 100 || from === to ? <p className="py-3 text-soft">{from === to ? "Choose two different budgets." : `${source.name} has nothing left to move this ${per}.`}</p> : (
        <Slide label="How much to move" max={max} step={100} start={Math.min(max, 1000)}>
          {(cents) => (
            <>
              <DotNumber value={money(cents)} className="order-first h-11 self-start" />
              <input type="hidden" name="amount" value={amountText(cents)} />
              <p className="small text-soft">{source.name} keeps {money(source.freeCents - cents)}. This changes this {per} only.</p>
              <button className="button mt-auto">Move {money(cents)}</button>
            </>
          )}
        </Slide>
      )}
    </ActionForm>
  );
}
