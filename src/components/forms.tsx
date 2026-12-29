"use client";

import { useActionState, useId, useRef, type ReactNode } from "react";
import { choosePassword, confirmAuthenticator, deleteMyAccount, openInvite, signIn, startAuthenticator, verifyCode, type FormState } from "@/app/actions/session";

export function Problem({ children }: { children?: ReactNode }) {
  return <p role="alert" className="text-alert font-medium empty:-mt-4">{children}</p>;
}

export function Field({ label, hint, ...props }: { label: string; hint?: string } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <input id={id} className="field" aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && <p id={`${id}-hint`} className="small mt-1.5 text-soft">{hint}</p>}
    </div>
  );
}

const CodeField = () => (
  <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus />
);

export function SignInForm() {
  const [state, action, busy] = useActionState<FormState, FormData>(signIn, {});
  return (
    <form action={action} className="grid gap-4">
      <Field label="Email" name="email" type="email" autoComplete="username" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
    </form>
  );
}

export function OpenInviteForm() {
  const [state, action, busy] = useActionState<FormState, FormData>(openInvite, {}), kept = useRef("");
  return (
    <form
      action={(form) => {
        const hash = window.location.hash.slice(1) || kept.current, back = new URLSearchParams(hash), access = back.get("access_token");
        const [type = "", token = ""] = hash.split(".");
        for (const [name, value] of access ? [["access", access], ["refresh", back.get("refresh_token") ?? ""]] : [["type", type], ["token", token]]) form.set(name, value);
        if (access) { kept.current = hash; window.history.replaceState(null, "", window.location.pathname); } // so it isn't left in the browser's history
        action(form);
      }}
      className="grid gap-4"
    >
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Opening…" : "Get started"}</button>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, busy] = useActionState<FormState, FormData>(choosePassword, {});
  return (
    <form action={action} className="grid gap-4">
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={14} maxLength={72} required hint="At least 14 characters. A few random words work well." />
      <Field label="Same password again" name="again" type="password" autoComplete="new-password" required />
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Saving…" : "Continue"}</button>
    </form>
  );
}

export function AuthenticatorForm({ label = "Show the QR code" }: { label?: string }) {
  const [started, start, starting] = useActionState<FormState>(startAuthenticator, {});
  const [state, confirm, busy] = useActionState<FormState, FormData>(confirmAuthenticator, {});
  if (!started.setup) {
    return (
      <form action={start} className="grid gap-4">
        <Problem>{started.error}</Problem>
        <button className="button" disabled={starting}>{starting ? "Preparing…" : label}</button>
      </form>
    );
  }
  return (
    <form action={confirm} className="grid gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- a one-off data image, never to be cached */}
      <img src={started.setup.qr} alt="QR code for your authenticator app" className="mx-auto size-48 rounded-2xl bg-(--qr) p-3" />
      <details className="small text-soft">
        <summary className="cursor-pointer py-2">Can’t scan it? Type this key instead</summary>
        <code className="block break-all rounded-xl bg-well p-3 text-ink">{started.setup.secret}</code>
      </details>
      <input type="hidden" name="factorId" value={started.setup.factorId} />
      <CodeField />
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Checking…" : "Turn it on"}</button>
    </form>
  );
}

export function VerifyForm({ next, factors }: { next: string; factors: { id: string; name: string }[] }) {
  const [state, action, busy] = useActionState<FormState, FormData>(verifyCode, {});
  const id = useId();
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      {factors.length > 1 && (
        <div>
          <label htmlFor={id} className="mb-1.5 block font-medium">Authenticator</label>
          <select id={id} name="factorId" className="field">{factors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
        </div>
      )}
      <CodeField />
      <Problem>{state.error}</Problem>
      <button className="button" disabled={busy}>{busy ? "Checking…" : "Unlock"}</button>
    </form>
  );
}

export function DeleteForm() {
  const [state, action, busy] = useActionState<FormState, FormData>(deleteMyAccount, {});
  return (
    <form action={action} className="grid max-w-sm gap-4">
      <Field label="Type delete to confirm" name="confirm" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
      <Problem>{state.error}</Problem>
      <button className="button justify-self-start" disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</button>
    </form>
  );
}
