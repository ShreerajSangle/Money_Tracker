"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { setUpMoney } from "@/app/actions/money";
import { parseBalance } from "@/lib/money/parse";
import { ActionForm } from "./action-form";
import { Field } from "./forms";
import { CurrencySelect } from "./currency-select";
import { starterBudgets } from "./icon-names";
import { Amount } from "./money-fields";
import { DeviceZone, PaySettings } from "./pay-settings";

const titles = ["What you already have.", "Your budgets.", "When you’re paid."];

/** One form in three short steps. Nothing is saved until the end. */
export function SetupSteps() {
  const [step, setStep] = useState(0), [others, setOthers] = useState<number[]>([]), [problem, setProblem] = useState("");
  const box = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null), last = useRef(0);
  // Start each step at its title, for screen readers and long phones.
  useEffect(() => { if (last.current !== step) { last.current = step; title.current?.focus(); } }, [step]);

  function next() {
    const inputs = [...box.current!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[data-step="${step}"] :is(input, select)`)];
    if (inputs.some((el) => !el.reportValidity())) return;
    const wrong = inputs.find((el) => el.inputMode === "decimal" && el.value.trim() && parseBalance(el.value) === null);
    if (wrong) { setProblem("Enter amounts as numbers, like 620 or 620.50."); wrong.focus(); return; }
    setProblem(""); setStep(step + 1);
  }
  return (
    <div ref={box} onKeyDown={(e) => { if (e.key === "Enter" && step < 2 && e.target instanceof HTMLInputElement) { e.preventDefault(); next(); } }}>
      <h1 ref={title} tabIndex={-1} className="display outline-none">{titles[step]}</h1>
      <p className="remark mb-6 mt-1">Step {step + 1} of 3.</p>
      <ActionForm action={setUpMoney} submit={step === 2 ? "Start tracking" : undefined} className="grid gap-5">
        <div data-step="0" hidden={step !== 0}>
          <div className="grid gap-5">
            <CurrencySelect hint="You can change this later, in Account." />
            <Amount label="In your main account" name="balance" placeholder="620.50" required hint="What’s in it right now. Everything you spend is counted from this." />
            {others.map((key, i) => (
              <div key={key} role="group" aria-label={`Account ${i + 2}`} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                <Field label="Account" name="account-name" maxLength={60} placeholder="Savings" autoComplete="off" required />
                <Amount label="In it now" name="account-balance" placeholder="400" />
                <button type="button" className="icon-button" aria-label={`Remove account ${i + 2}`} onClick={() => setOthers(others.filter((k) => k !== key))}><X aria-hidden size={18} /></button>
              </div>
            ))}
            {others.length < 20 && <button type="button" className="button button-quiet justify-self-start" onClick={() => setOthers([...others, (others.at(-1) ?? 0) + 1])}><Plus aria-hidden size={18} />Add another account</button>}
            <p className="small text-soft">This is money you already have, so it’s never counted as salary.</p>
          </div>
        </div>
        <div data-step="1" hidden={step !== 1}>
          <p className="mb-4 text-soft">What you’d like to keep each one under in a month. Leave any blank to skip it. You can add your own later, by the month or the year.</p>
          <div className="grid grid-cols-2 gap-3">{starterBudgets.map((b) => <Amount key={b.name} label={b.name} name={`limit-${b.name}`} placeholder="0" />)}</div>
        </div>
        {/* Only in the page on its own step, so a required box can't block the ones before it. */}
        {step === 2 && <div className="grid gap-5"><PaySettings cadence="" /></div>}
        <DeviceZone />
        {problem && <p role="alert" className="font-medium text-alert">{problem}</p>}
        {step < 2 && <button type="button" className="button" onClick={next}>Continue</button>}
      </ActionForm>
      {step > 0 && <button type="button" className="button button-quiet mt-3 w-full" onClick={() => { setProblem(""); setStep(step - 1); }}>Back</button>}
    </div>
  );
}
