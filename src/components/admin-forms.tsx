"use client";

import { startTransition, useActionState, useState } from "react";
import { invite, remove, reset, type AdminState } from "@/app/actions/admin";
import { Confirm } from "./action-form";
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
  const [asking, setAsking] = useState<"reset" | "remove" | null>(null);
  const run = () => { const data = new FormData(); data.set("userId", userId); startTransition(() => (asking === "remove" ? removeAction : resetAction)(data)); };
  const error = removeState.error ?? resetState.error;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button-quiet" disabled={resetting} onClick={() => setAsking("reset")}>{removed ? "Let back in" : "Reset access"}</button>
        {!removed && <button type="button" className="button button-quiet text-alert" disabled={removing} onClick={() => setAsking("remove")}>Remove</button>}
      </div>
      {asking && <Confirm yes={asking === "remove" ? "Remove them" : removed ? "Let them in" : "Reset it"} onYes={run} onClose={() => setAsking(null)}
        text={asking === "remove" ? `Remove ${name}? They lose access immediately. Their records are kept.` : `${removed ? "Let" : "Reset"} ${name}${removed ? " back in" : ""}? This signs them out and clears their authenticators. They keep their records.`} />}
      {error && <Problem>{error}</Problem>}
      {resetState.link && <OneTimeLink key={resetState.link} link={resetState.link} />}
    </div>
  );
}
