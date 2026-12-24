"use client";

import { Check, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { startTransition, useId, useOptimistic, useState, type ReactNode } from "react";
import { addPay, addSpending, payBill, payDebt, removeItem, removeMovement, setAmount, setCategory } from "@/app/actions/money";
import { euro } from "@/lib/money/format";
import { parseAmount, parseQuickAdd } from "@/lib/money/parse";
import { ActionForm, Sheet } from "./action-form";
import { Field } from "./forms";
import { iconNames } from "./icon-names";
import { icons } from "./icons";
import { ReceiptField } from "./receipt-field";
import { ShareFields, type Shared } from "./share-fields";

export type Choice = { id: string; name: string; icon: string; color: string };
export type Account = { id: string; name: string };

export function Amount(props: { label: string; name: string; hint?: string; defaultValue?: string; required?: boolean; placeholder?: string }) {
  return <Field inputMode="decimal" autoComplete="off" maxLength={14} {...props} />;
}

export function Select({ label, options, ...props }: { label: string; options: [string, string][] } & React.ComponentProps<"select">) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <select id={id} className="field" {...props}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
    </div>
  );
}

export function IconPicker({ value }: { value: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">Picture</legend>
      <div className="flex flex-wrap gap-1">
        {iconNames.map((name) => {
          const Icon = icons[name];
          return (
            <label key={name} className="chip w-11 justify-center px-0">
              <input type="radio" name="icon" value={name} defaultChecked={name === value} aria-label={name.replace("-", " ")} className="sr-only" /><Icon aria-hidden size={18} />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** An amount that may be split with other people. */
export function SharedAmount({ defaultValue, now, lastPeople, kind }: { defaultValue?: string; now?: Shared; lastPeople: number | null; kind: "spending" | "bill" }) {
  const [text, setText] = useState(defaultValue ?? "");
  return (
    <>
      <Field label="Amount" name="amount" inputMode="decimal" autoComplete="off" maxLength={14} placeholder="40" defaultValue={defaultValue} onChange={(e) => setText(e.target.value)} hint={now ? "The full amount, before splitting." : undefined} required />
      <ShareFields cents={parseAmount(text)} now={now} lastPeople={lastPeople} kind={kind} />
    </>
  );
}

/** Offered beside pay, but only to people who keep a savings account here. */
export function SavingsPart({ savings }: { savings: Account[] }) {
  if (savings.length === 0) return null;
  return (
    <>
      <Amount label={savings.length > 1 ? "Move some to savings" : `Move some to ${savings[0].name}`} name="save" placeholder="0" hint="Optional. It’s a transfer, so it never counts as spending." />
      {savings.length > 1 ? <Select label="Which account" name="account" options={savings.map((s) => [s.id, s.name])} /> : <input type="hidden" name="account" value={savings[0].id} />}
    </>
  );
}

export function AddPay({ savings, today, since }: { savings: Account[]; today: string; since: string }) {
  return (
    <ActionForm action={addPay} submit="Add pay">
      <Amount label="What you received" name="amount" placeholder="450" required />
      <Field label="Day it arrived" name="day" type="date" defaultValue={today} min={since} max={today} hint="It counts in the month of this day." required />
      <Select label="What is it?" name="what" options={[["pay", "Pay"], ["other", "Other money in"]]} />
      <SavingsPart savings={savings} />
    </ActionForm>
  );
}

export type AddDetails = { choices: Choice[]; today: string; since: string; lastPeople: number | null };

/** The phone's middle button: spending first, since it's needed most, or pay. */
export function AddEither({ savings, ...add }: AddDetails & { savings: Account[] }) {
  const [pay, setPay] = useState(false);
  return (
    <>
      <div className="mb-4 flex gap-1.5">
        {[false, true].map((v) => <button key={String(v)} type="button" className="chip" aria-pressed={pay === v} onClick={() => setPay(v)}>{v ? "Pay" : "Spending"}</button>)}
      </div>
      {pay ? <AddPay savings={savings} today={add.today} since={add.since} /> : <QuickAdd {...add} />}
    </>
  );
}

/** "coffee 4.50", with a budget to file it under. */
export function QuickAdd({ choices, today, since, lastPeople, compact = false }: AddDetails & { compact?: boolean }) {
  const [text, setText] = useState("");
  return (
    <ActionForm action={addSpending} submit={<><Plus aria-hidden size={18} />Add spending</>} className="grid gap-3">
      <Field label="What did you buy?" name="text" placeholder="Like coffee 4.50" maxLength={140} autoComplete="off" enterKeyHint="done" onChange={(e) => setText(e.target.value)} required />
      {choices.length > 0 && (
        <fieldset>
          <legend className="small mb-2 text-soft">Budget. Leave it and we use the one from last time.</legend>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((c) => {
              const Icon = icons[c.icon as keyof typeof icons] ?? icons.circle;
              return <label key={c.id} className="chip"><input type="radio" name="category" value={c.id} className="sr-only" /><Icon aria-hidden size={16} />{c.name}</label>;
            })}
          </div>
        </fieldset>
      )}
      {!compact && (
        <>
          <Field label="Day" name="day" type="date" defaultValue={today} min={since} max={today} required />
          <ShareFields cents={parseQuickAdd(text)?.cents ?? null} lastPeople={lastPeople} />
          <ReceiptField />
        </>
      )}
    </ActionForm>
  );
}

export function CategorySelect({ payment, value, label, choices }: { payment: string; value: string; label: string; choices: Choice[] }) {
  const [shown, setShown] = useOptimistic(value);
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <select className="field small" aria-label={`Budget for ${label}`} aria-invalid={failed || undefined} value={shown}
        onChange={(e) => { const next = e.target.value; startTransition(async () => { setShown(next); const result = await setCategory(payment, next); setFailed(!!result.error); }); }}>
        <option value="">No budget</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {failed && <p role="alert" className="small text-alert">Not saved. Try again.</p>}
    </div>
  );
}

/** Minus and plus on an amount per week, month or year. */
export function Stepper({ table, id, name, cents, per, step = 500 }: { table: "categories" | "goals"; id: string; name: string; cents: number; per: "week" | "month" | "year"; step?: number }) {
  const [shown, setShown] = useOptimistic(cents);
  const [failed, setFailed] = useState(false);
  const change = (by: number) => {
    const next = Math.max(0, shown + by);
    startTransition(async () => { setShown(next); const result = await setAmount(table, id, next); setFailed(!!result.error); });
  };
  return (
    <div className="flex items-center">
      <button type="button" className="icon-button" aria-label={`${name}: ${euro(step)} less a ${per}`} disabled={shown === 0} onClick={() => change(-step)}><Minus aria-hidden size={16} /></button>
      <span className={`min-w-14 text-center font-semibold ${failed ? "text-alert" : ""}`} aria-live="polite">{failed ? "Not saved" : euro(shown)}</span>
      <button type="button" className="icon-button" aria-label={`${name}: ${euro(step)} more a ${per}`} onClick={() => change(step)}><Plus aria-hidden size={16} /></button>
    </div>
  );
}

/** The round tick beside a bill or debt payment. */
export function PayTick({ kind, id, due, name, cents }: { kind: "bill" | "debt"; id: string; due: string; name: string; cents: number }) {
  return (
    <ActionForm action={kind === "bill" ? payBill : payDebt} hidden={{ id, due }} className="contents" buttonClass="tick" buttonLabel={`Mark ${name}, ${euro(cents)}, as paid`}
      submit={<span><Check aria-hidden size={16} strokeWidth={3} /></span>} />
  );
}

export function RemoveMovement({ id, label, ask, children }: { id: string; label: string; ask?: string; children?: ReactNode }) {
  return <ActionForm action={removeMovement} hidden={{ id }} ask={ask} className="contents" buttonClass="icon-button" buttonLabel={label} submit={children ?? <Trash2 aria-hidden size={17} />} />;
}

export function EditSheet({ title, name, children, remove }: { title: string; name: string; children: ReactNode; remove?: { table: "categories" | "bills" | "goals" | "debts" | "savings"; id: string; ask: string } }) {
  return (
    <Sheet title={title} trigger={<Pencil aria-hidden size={16} />} className="icon-button" label={`Edit ${name}`}>
      {children}
      {remove && <ActionForm action={removeItem} hidden={{ table: remove.table, id: remove.id }} ask={remove.ask} className="mt-3 grid gap-2" submit={`Delete ${name}`} busy="Deleting…" buttonClass="button button-quiet text-alert" />}
    </Sheet>
  );
}

/** Pick an amount by sliding. Works out what it would change before anything is saved. */
export function Slide({ label, max, step = 500, start, children, text }: { label: string; max: number; step?: number; start?: number; text?: (cents: number) => string; children: (cents: number) => ReactNode }) {
  const [cents, setCents] = useState(start ?? Math.min(max, 2000));
  const id = useId(), value = Math.min(cents, max);
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <input id={id} type="range" className="slider" min={step} max={Math.max(step, max)} step={step} value={value} aria-valuetext={(text ?? euro)(value)} onChange={(e) => setCents(Number(e.target.value))} />
      {children(value)}
    </>
  );
}

