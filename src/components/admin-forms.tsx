"use client";

import { startTransition, useActionState, useState } from "react";
import { invite, remove, reset, type AdminState } from "@/app/actions/admin";
import { Confirm } from "./action-form";
import { Field, Problem } from "./forms";

/** Says where the link went. Only when it couldn't be emailed does the link itself show, to pass on by hand. */
function Outcome({ state: { sent, link, limited } }: { state: AdminState }) {
  const [copied, setCopied] = useState(false);
  if (sent) return <p className="rounded-2xl bg-well p-4 font-medium" role="status">Sent to <span className="break-all">{sent}</span>. It comes from “Supabase Auth” and its link works once, so tell them to look out for it.</p>;
  if (!link) return null;
  return (
    <div className="grid gap-2 rounded-2xl bg-well p-4" role="status">
      <p className="font-medium">{limited ? "Supabase’s limit of 2 emails an hour is used up. Try again in an hour, or send this link privately yourself." : "The email couldn’t be sent. Send this link privately."} It works once and won’t be shown again.</p>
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
      <button className="button" disabled={busy}>{busy ? "Sending…" : "Send invite"}</button>
      <Outcome key={state.link} state={state} />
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
        text={asking === "remove" ? `Remove ${name}? They lose access immediately. Their records are kept.` : `${removed ? "Let" : "Reset"} ${name}${removed ? " back in" : ""}? This signs them out and clears their authenticators. They keep their records, and get a new link by email.`} />}
      {error && <Problem>{error}</Problem>}
      <Outcome key={resetState.link} state={resetState} />
    </div>
  );
}
