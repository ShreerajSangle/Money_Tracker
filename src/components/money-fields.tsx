"use client";

import { Check, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { startTransition, useEffect, useEffectEvent, useId, useOptimistic, useRef, useState, type ReactNode, type RefObject } from "react";
import { addPay, addSpending, correctBalance, payBill, payDebt, removeItem, removeMovement, saveSavings, setAmount, setCategory, transfer } from "@/app/actions/money";
import { amountText } from "@/lib/money/format";
import { parseAmount, parseQuickAdd } from "@/lib/money/parse";
import { AddFiles, type Photos } from "./add-files";
import { useMoney } from "./currency";
import { ActionForm, Sheet } from "./action-form";
import { Field } from "./forms";
import { iconNames } from "./icon-names";
import { LiveNumber } from "./live";
import { icons } from "./icons";
import { budgetOptions } from "./options";
import { ReceiptField } from "./receipt-field";
import { PartsField } from "./parts-field";
import { ShareFields, type Shared } from "./share-fields";
import type { Part } from "@/lib/money/plan";

export type Choice = { id: string; name: string; icon: string; color: string };
export type Account = { id: string; name: string };

export function Amount(props: { label: string; name: string; hint?: string; defaultValue?: string; required?: boolean; placeholder?: string }) {
  return <Field inputMode="decimal" autoComplete="off" maxLength={18} {...props} />;
}

/** Runs when the form around `box` is cleared, which happens after each save. */
function useCleared(box: RefObject<{ form: HTMLFormElement | null } | null>, then: () => void) {
  const latest = useEffectEvent(then);
  useEffect(() => {
    const form = box.current?.form, again = () => latest();
    form?.addEventListener("reset", again);
    return () => form?.removeEventListener("reset", again);
  }, [box]);
}

export function Select({ label, options, ...props }: { label: string; options: [string, string][] } & React.ComponentProps<"select">) {
  const id = useId(), box = useRef<HTMLSelectElement>(null), [, showAgain] = useState(0);
  // Clearing a form puts the browser back on the first choice. Drawing again shows the one React holds.
  useCleared(box, () => showAgain((n) => n + 1));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <select ref={box} id={id} className="field" {...props}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
    </div>
  );
}

export function IconPicker({ value }: { value: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">Icon</legend>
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
export function SharedAmount({ defaultValue, now, lastPeople, kind, budget }: {
  defaultValue?: string; now?: Shared; lastPeople: number | null; kind: "spending" | "bill"; budget?: { value: string; parts?: Part[] | null; options: [string, string][] };
}) {
  const [text, setText] = useState(defaultValue ?? ""), [split, setSplit] = useState(!!budget?.parts);
  return (
    <>
      <Field label="Amount" name="amount" inputMode="decimal" autoComplete="off" maxLength={18} placeholder="40" defaultValue={defaultValue} onChange={(e) => setText(e.target.value)} hint={now ? "The full amount, before splitting." : undefined} required />
      <ShareFields cents={parseAmount(text)} now={now} lastPeople={lastPeople} kind={kind} />
      {budget && !split && <Select label="Budget" name="category" defaultValue={budget.value} options={budget.options} />}
      {budget && split && <input type="hidden" name="category" value="" />}
      {budget && <PartsField cents={parseAmount(text)} now={budget.parts} options={budget.options} onChange={setSplit} />}
    </>
  );
}

/** Which account money went into, and any part of it to move on to savings. Asks nothing of someone with one account. */
export function PaidInto({ savings }: { savings: Account[] }) {
  const [into, setInto] = useState("");
  if (savings.length === 0) return null;
  return (
    <>
      <AccountSelect label="Which account did it go into?" name="into" savings={savings} value={into} onChange={(e) => setInto(e.target.value)} />
      {!into && (
        <>
          <Amount label={savings.length > 1 ? "Move some to savings" : `Move some to ${savings[0].name}`} name="save" placeholder="0" hint="Optional. It’s saved as a transfer, not as spending." />
          {savings.length > 1 ? <Select label="Which savings account" name="account" options={savings.map((s) => [s.id, s.name])} /> : <input type="hidden" name="account" value={savings[0].id} />}
        </>
      )}
    </>
  );
}

export function AccountSelect({ savings, ...props }: { savings: Account[] } & Omit<React.ComponentProps<typeof Select>, "options">) {
  return <Select {...props} options={[["", "Main account"], ...savings.map((s): [string, string] => [s.id, s.name])]} />;
}

export type AccountDetails = { savings: Account[]; today: string; since: string };

export function AddPay({ savings, today, since, choices = [] }: AccountDetails & { choices?: Choice[] }) {
  const [what, setWhat] = useState("pay");
  return (
    <ActionForm action={addPay} submit="Save it">
      <Amount label="What you received" name="amount" placeholder="450" required />
      <Field label="Day it arrived" name="day" type="date" defaultValue={today} min={since} max={today} hint="It counts in the week and month of this day." required />
      <Select label="What is it?" name="what" value={what} onChange={(e) => setWhat(e.target.value)} options={[["pay", "Salary"], ["other", "Other money in"], ["refund", "A refund"]]} />
      {what === "refund" ? (
        <>
          <Field label="Who refunded you" name="label" maxLength={120} placeholder="Zara" autoComplete="off" required />
          <Select label="Budget it comes off" name="category" options={budgetOptions(choices)} />
        </>
      ) : <PaidInto savings={savings} />}
    </ActionForm>
  );
}

/** Moves money between any two accounts. */
export function TransferForm({ savings, today, since, first, className, children }: AccountDetails & { first?: string; className?: string; children?: ReactNode }) {
  const [from, setFrom] = useState(""), [to, setTo] = useState(first ?? savings[0]?.id ?? "");
  // Choosing the same account twice swaps the two, which is what moving money back needs.
  const pick = (side: "from" | "to", id: string) => { if (side === "from") { if (id === to) setTo(from); setFrom(id); } else { if (id === from) setFrom(to); setTo(id); } };
  return (
    <ActionForm action={transfer} submit="Move it" className={className}>
      <Amount label="How much" name="amount" placeholder="100" required />
      <AccountSelect label="From" name="from" savings={savings} value={from} onChange={(e) => pick("from", e.target.value)} />
      <AccountSelect label="To" name="to" savings={savings} value={to} onChange={(e) => pick("to", e.target.value)} />
      <Field label="Day you moved it" name="day" type="date" defaultValue={today} min={since} max={today} required />
      {children}
    </ActionForm>
  );
}

export function SavingsForm({ account }: { account?: Account & { balanceCents: number } }) {
  return (
    <ActionForm action={saveSavings} hidden={{ id: account?.id ?? "" }} submit={account ? "Save" : "Add account"}>
      <Field label="Name" name="name" defaultValue={account?.name} maxLength={60} placeholder="Backup account" autoComplete="off" required />
      <Amount label="In it now" name="balance" defaultValue={account && amountText(account.balanceCents)} placeholder="0" required hint={account ? "Got interest, or doesn’t match your bank? Enter the real amount and we’ll record the difference as a correction." : "This is its opening balance. It isn’t counted as salary."} />
    </ActionForm>
  );
}

/** The main account's amount. The difference is recorded, so nothing already entered changes. */
export function BalanceForm({ cents }: { cents: number }) {
  return (
    <ActionForm action={correctBalance} submit="Save">
      <Amount label="In it now" name="balance" defaultValue={amountText(cents)} required hint="Enter what your bank says. We’ll record the difference as a correction, not as spending or salary." />
    </ActionForm>
  );
}

export type AddDetails = { choices: Choice[]; today: string; since: string; lastPeople: number | null };

/** The phone's middle button: spending first, since it's needed most, then salary, and transfers for people with two accounts. */
export function AddAny({ savings, photos, ...add }: AddDetails & { savings: Account[]; photos: Photos }) {
  const [what, setWhat] = useState("Spending");
  const accounts = { savings, today: add.today, since: add.since };
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {["Spending", "Salary", ...(savings.length ? ["Transfer"] : []), "Files"].map((v) => <button key={v} type="button" className="chip" aria-pressed={what === v} onClick={() => setWhat(v)}>{v}</button>)}
      </div>
      {what === "Spending" ? <QuickAdd {...add} /> : what === "Salary" ? <AddPay {...accounts} choices={add.choices} /> : what === "Transfer" ? <TransferForm {...accounts} /> : <AddFiles photos={photos} />}
    </>
  );
}

/** "coffee 4.50", with a budget to file it under. The short one shows the budgets once there is something to file. `filed` holds the budget each name went to last. The one with `live` counts the amount up in dots as it is written. */
export function QuickAdd({ choices, today, since, lastPeople, compact = false, live = false, filed = {} }: AddDetails & { compact?: boolean; live?: boolean; filed?: Record<string, string> }) {
  const { money } = useMoney();
  const [text, setText] = useState(""), [picked, setPicked] = useState<string | null>(null), box = useRef<HTMLFieldSetElement>(null);
  useCleared(box, () => { setText(""); setPicked(null); });
  const label = (parseQuickAdd(text)?.label ?? text).trim().toLowerCase();
  const guess = label.length < 3 ? undefined : filed[label] ?? Object.entries(filed).find(([name]) => name.startsWith(label))?.[1];
  const chosen = picked ?? guess ?? "";
  return (
    <ActionForm action={addSpending} submit={<><Plus aria-hidden size={18} />{live ? "Add it" : "Add spending"}</>} className={compact ? "quick-add" : live ? "flex flex-1 flex-col gap-4" : "grid gap-3"}>
      {live && <LiveNumber value={money(parseQuickAdd(text)?.cents ?? 0)} className="h-12 self-start" />}
      <Field label="What did you buy?" name="text" placeholder="Like coffee 4.50" maxLength={140} autoComplete="off" enterKeyHint="done" onChange={(e) => setText(e.target.value)} required />
      {choices.length > 0 && (
        <fieldset ref={box} tabIndex={-1}>
          <legend className="small float-left mb-2 w-full text-soft">{chosen && !picked ? "Budget, as last time." : "Budget. Leave it and we use the one from last time."}</legend>
          <div className="clear-both flex flex-wrap gap-1.5">
            {choices.map((c) => {
              const Icon = icons[c.icon as keyof typeof icons] ?? icons.circle;
              return <label key={c.id} className="chip"><input type="radio" name="category" value={c.id} checked={chosen === c.id} onChange={() => setPicked(c.id)} className="sr-only" /><Icon aria-hidden size={16} />{c.name}</label>;
            })}
          </div>
        </fieldset>
      )}
      {!compact && !live && (
        <>
          <Field label="Day" name="day" type="date" defaultValue={today} min={since} max={today} required />
          <ShareFields cents={parseQuickAdd(text)?.cents ?? null} lastPeople={lastPeople} />
          <ReceiptField />
        </>
      )}
    </ActionForm>
  );
}

export function CategorySelect({ payment, value, label, choices, split = false }: { payment: string; value: string; label: string; choices: Choice[]; split?: boolean }) {
  const [shown, setShown] = useOptimistic(split ? "split" : value);
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <select className="field small" aria-label={`Budget for ${label}`} aria-invalid={failed || undefined} value={shown}
        onChange={(e) => { const next = e.target.value; startTransition(async () => { setShown(next); const result = await setCategory(payment, next); setFailed(!!result.error); }); }}>
        {split && <option value="split" disabled>Split</option>}
        <option value="">No budget</option>
        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {failed && <p role="alert" className="small text-alert">Not saved. Try again.</p>}
    </div>
  );
}

/** Minus and plus on an amount per week, month, year or payment. The bare one leaves out the amount, for beside a line that already says it. */
export function Stepper({ table, id, name, cents, per, step = 500, least = 0, bare = false }: { table: "categories" | "goals" | "debts"; id: string; name: string; cents: number; per: "week" | "month" | "year" | "payment"; step?: number; least?: number; bare?: boolean }) {
  const { money } = useMoney();
  const [shown, setShown] = useOptimistic(cents);
  const [failed, setFailed] = useState(false);
  const change = (by: number) => {
    const next = Math.max(least, shown + by);
    startTransition(async () => { setShown(next); const result = await setAmount(table, id, next); setFailed(!!result.error); });
  };
  return (
    <div className="flex items-center">
      <button type="button" className="icon-button" aria-label={`${name}: ${money(step)} less a ${per}`} disabled={shown <= least} onClick={() => change(-step)}><Minus aria-hidden size={16} /></button>
      <span className={bare && !failed ? "sr-only" : `min-w-14 text-center font-semibold ${failed ? "text-alert" : ""}`} aria-live="polite">{failed ? "Not saved" : money(shown)}</span>
      <button type="button" className="icon-button" aria-label={`${name}: ${money(step)} more a ${per}`} onClick={() => change(step)}><Plus aria-hidden size={16} /></button>
    </div>
  );
}

/** One press that puts a little more into a budget. */
export function RaiseLimit({ id, name, cents, step, className = "button" }: { id: string; name: string; cents: number; step: number; className?: string }) {
  const { money } = useMoney();
  return <ActionForm action={() => setAmount("categories", id, cents + step)} className="grid gap-1" buttonClass={className} buttonLabel={`Add ${money(step)} to ${name}`} submit={<><Plus aria-hidden size={18} />Add {money(step)}</>} said={`${name} is now ${money(cents + step)}.`} />;
}

/** The round tick beside a bill or debt payment, or a button with words. */
export function PayTick({ kind, id, due, name, cents, words }: { kind: "bill" | "debt"; id: string; due: string; name: string; cents: number; words?: string }) {
  const { money } = useMoney();
  return (
    <ActionForm action={kind === "bill" ? payBill : payDebt} hidden={{ id, due }} className="contents" said={`${name} paid. ${money(cents)} left the bank.`} buttonClass={words ? "button" : "tick"} buttonLabel={words ? `${words}: ${name}, ${money(cents)}` : `Mark ${name}, ${money(cents)}, as paid`}
      submit={words ? <><Check aria-hidden size={18} />{words}</> : <span><Check aria-hidden size={16} strokeWidth={3} /></span>} />
  );
}

export function RemoveMovement({ id, label, ask, children }: { id: string; label: string; ask?: string; children?: ReactNode }) {
  return <ActionForm action={removeMovement} hidden={{ id }} ask={ask} yes="Delete" said={ask ? "Deleted." : "Undone."} className="contents" buttonClass="icon-button" buttonLabel={label} submit={children ?? <Trash2 aria-hidden size={17} />} />;
}

/** Opens from a pencil, or from the amount itself when one is given. */
export function EditSheet({ title, name, amount, children, remove }: { title: string; name: string; amount?: string; children: ReactNode; remove?: { table: "categories" | "bills" | "goals" | "debts" | "savings"; id: string; ask: string } }) {
  return (
    <Sheet title={title} trigger={<><Pencil aria-hidden size={amount ? 14 : 16} />{amount}</>} className={amount ? "amount-button" : "icon-button"} label={`Edit ${name}${amount ? `, ${amount}` : ""}`}>
      {children}
      {remove && <ActionForm action={removeItem} hidden={{ table: remove.table, id: remove.id }} ask={remove.ask} yes="Delete" said={`${name} is deleted.`} className="mt-3 grid gap-2" submit={`Delete ${name}`} busy="Deleting…" buttonClass="button button-quiet text-alert" />}
    </Sheet>
  );
}

/** Pick an amount by sliding. Works out what it would change before anything is saved. */
export function Slide({ label, max, step = 500, start, children, text }: { label: string; max: number; step?: number; start?: number; text?: (cents: number) => string; children: (cents: number) => ReactNode }) {
  const { money } = useMoney();
  const [cents, setCents] = useState(start ?? Math.min(max, 2000));
  const id = useId(), value = Math.min(cents, max);
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <input id={id} type="range" className="slider" min={step} max={Math.max(step, max)} step={step} value={value} aria-valuetext={(text ?? money)(value)} onChange={(e) => setCents(Number(e.target.value))} />
      {children(value)}
    </>
  );
}

