"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { MoneyState } from "@/lib/money/record";
import { toast } from "./toast";

export const CloseSheet = createContext<(() => void) | null>(null);
const show = (el: HTMLDialogElement | null) => {
  if (!el || el.open) return;
  el.showModal();
  el.querySelector<HTMLInputElement>('input[name="text"]')?.focus(); // adding spending: start typing straight away
};

/** A button that opens a form. A window on a laptop, a sheet from the bottom on a phone. */
export function Sheet({ title, trigger, className = "button", label, children }: { title: string; trigger: ReactNode; className?: string; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) show(dialog.current); }, [open]);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)}>{trigger}</button>
      {/* In the body, or it would take the light lettering of a dark card it opens from. */}
      {open && createPortal(
        <dialog ref={dialog} className="sheet text-left" aria-label={title} onClose={(e) => { if (e.target === e.currentTarget) setOpen(false); }} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
            <button type="button" className="icon-button -mr-2" aria-label="Close" onClick={() => dialog.current?.close()}><X aria-hidden size={20} /></button>
          </div>
          <CloseSheet value={() => dialog.current?.close()}>{children}</CloseSheet>
        </dialog>, document.body,
      )}
    </>
  );
}

/** Asked before something that can’t be undone. Closing it any other way than with the button changes nothing. */
export function Confirm({ text, yes, onYes, onClose }: { text: string; yes: string; onYes: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return createPortal(
    <dialog ref={dialog} role="alertdialog" aria-labelledby={id} className="sheet confirm" onClose={(e) => { e.stopPropagation(); onClose(); }} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <p id={id} className="text-lg font-medium leading-snug">{text}</p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" className="button button-quiet" autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="button" data-yes onClick={() => { onYes(); dialog.current?.close(); }}>{yes}</button>
      </div>
    </dialog>, document.body,
  );
}

type Props = {
  action: (state: MoneyState, form: FormData) => Promise<MoneyState>;
  submit?: ReactNode; busy?: string; hidden?: Record<string, string>; className?: string; buttonClass?: string; buttonLabel?: string; children?: ReactNode;
  /** A question to answer first, and the button that agrees to it. */
  ask?: string; yes?: string;
  /** What to say once it worked, when the action has nothing more exact to say. */
  said?: string;
  /** Leaves the sheet open once saved, and says so inside it. */
  stay?: boolean;
};

/** Keeps what was typed when something is wrong, and clears or closes once it is saved. */
export function ActionForm({ action, submit, busy = "Saving…", hidden = {}, ask, yes = "Yes", said = "Saved.", className = "grid gap-4", buttonClass = "button", buttonLabel, children, stay = false }: Props) {
  const [state, dispatch, pending] = useActionState(async (before: MoneyState, data: FormData) => {
    const after = await action(before, data);
    if (after.done && !stay) toast(after.note ?? said);
    return after;
  }, {});
  const [asking, setAsking] = useState<FormData | null>(null);
  const close = useContext(CloseSheet);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.done) return;
    form.current?.reset();
    if (!stay) close?.();
    // Only when a save finishes, not whenever the sheet re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.done]);
  const send = (data: FormData) => startTransition(() => dispatch(data));
  return (
    <form
      ref={form} action={dispatch} className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        if (ask) setAsking(data); else send(data);
      }}
    >
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      {state.error && <p role="alert" className="font-medium text-alert">{state.error}</p>}
      {stay && state.note && !state.error && <p role="status" className="small text-soft">{state.note}</p>}
      {submit && <button className={buttonClass} aria-label={buttonLabel} disabled={pending} aria-busy={pending}>{pending && typeof submit === "string" ? busy : submit}</button>}
      {ask && asking && <Confirm text={ask} yes={yes} onYes={() => send(asking)} onClose={() => setAsking(null)} />}
    </form>
  );
}
