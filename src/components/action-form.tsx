"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { MoneyState } from "@/lib/money/record";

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
        <dialog ref={dialog} className="sheet text-left" aria-label={title} onClose={() => setOpen(false)} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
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

type Props = {
  action: (state: MoneyState, form: FormData) => Promise<MoneyState>;
  submit?: ReactNode; busy?: string; hidden?: Record<string, string>; ask?: string; className?: string; buttonClass?: string; buttonLabel?: string; children?: ReactNode;
  /** Leaves the sheet open once saved. */
  stay?: boolean;
};

/** Keeps what was typed when something is wrong, and clears or closes once it is saved. */
export function ActionForm({ action, submit, busy = "Saving…", hidden = {}, ask, className = "grid gap-4", buttonClass = "button", buttonLabel, children, stay = false }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});
  const close = useContext(CloseSheet);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.done) return;
    form.current?.reset();
    if (!stay) close?.();
    // Only when a save finishes, not whenever the sheet re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.done]);
  return (
    <form
      ref={form} action={dispatch} className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || (ask && !window.confirm(ask))) return;
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => dispatch(data));
      }}
    >
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      {state.error && <p role="alert" className="font-medium text-alert">{state.error}</p>}
      {state.note && !state.error && <p role="status" className="small text-soft">{state.note}</p>}
      {submit && <button className={buttonClass} aria-label={buttonLabel} disabled={pending} aria-busy={pending}>{pending && typeof submit === "string" ? busy : submit}</button>}
    </form>
  );
}
