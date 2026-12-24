"use client";

import { useActionState, useState } from "react";
import { invite, remove, reset, type AdminState } from "@/app/actions/admin";
import { Field, Problem } from "./forms";

function OneTimeLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2 rounded-2xl bg-well p-4" role="status">
      <p className="font-medium">Send this link privately. It works once and won’t be shown again.</p>
      <code className="small break-all">{link}</code>
      <button type="button" className="button justify-self-start" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

export function InviteForm() {
  const [state, action, busy] = useActionState<AdminState, FormData>(invite, {});
  return (
    <form action={action} className="grid gap-4">
      <Field label="Name" name="name" maxLength={60} autoComplete="off" required />
      <Field label="Email" name="email" type="email" autoComplete="off" required />
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Creating…" : "Create invite link"}</button>
      {state.link && <OneTimeLink key={state.link} link={state.link} />}
    </form>
  );
}

export function MemberActions({ userId, name, removed }: { userId: string; name: string; removed: boolean }) {
  const [removeState, removeAction, removing] = useActionState<AdminState, FormData>(remove, {});
  const [resetState, resetAction, resetting] = useActionState<AdminState, FormData>(reset, {});
  const ask = (text: string) => (e: React.FormEvent) => { if (!window.confirm(text)) e.preventDefault(); };
  const error = removeState.error ?? resetState.error;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <form action={resetAction} onSubmit={ask(`Reset ${name}? This signs them out and clears their authenticators. They keep their records.`)}>
          <input type="hidden" name="userId" value={userId} />
          <button className="button button-quiet" disabled={resetting}>{removed ? "Let back in" : "Reset access"}</button>
        </form>
        {!removed && (
          <form action={removeAction} onSubmit={ask(`Remove ${name}? They lose access immediately. Their records are kept.`)}>
            <input type="hidden" name="userId" value={userId} />
            <button className="button button-quiet text-alert" disabled={removing}>Remove</button>
          </form>
        )}
      </div>
      {error && <Problem>{error}</Problem>}
      {resetState.link && <OneTimeLink key={resetState.link} link={resetState.link} />}
    </div>
  );
}
