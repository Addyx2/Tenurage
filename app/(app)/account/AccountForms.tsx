"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { changePasswordAction, saveNameAction, type AccountState } from "./actions";

function Outcome({ state }: { state: AccountState }) {
  if (state.error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state.saved) return <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.saved}</p>;
  return null;
}

export function NameForm({ firstName, lastName }: { firstName: string; lastName: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(saveNameAction, {});
  return (
    <form action={action} className="mt-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="firstName" className={labelClass}>First name</label><input id="firstName" name="firstName" required maxLength={60} autoComplete="given-name" defaultValue={firstName} className={`mt-1 ${inputClass}`} /></div>
        <div><label htmlFor="lastName" className={labelClass}>Last name</label><input id="lastName" name="lastName" required maxLength={60} autoComplete="family-name" defaultValue={lastName} className={`mt-1 ${inputClass}`} /></div>
      </div>
      <Outcome state={state} />
      <button disabled={pending} className={buttonClass}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="mt-4 space-y-4">
      <div><label htmlFor="current" className={labelClass}>Current password</label><input id="current" name="current" type="password" required autoComplete="current-password" className={`mt-1 ${inputClass}`} /></div>
      <div><label htmlFor="password" className={labelClass}>New password</label><input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">At least 10 characters.</p></div>
      <Outcome state={state} />
      <button disabled={pending} className={buttonClass}>{pending ? "Changing…" : "Change password"}</button>
    </form>
  );
}
