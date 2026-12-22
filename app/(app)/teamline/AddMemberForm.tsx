"use client";

import { useActionState } from "react";

import { LinkBox } from "./MemberLink";
import { addMemberAction, type AddMemberState } from "./actions";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500";

export function AddMemberForm() {
  const [state, action, pending] = useActionState<AddMemberState, FormData>(addMemberAction, {});
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-5">
      <input name="firstName" placeholder="First name" required aria-label="First name" className={field} />
      <input name="lastName" placeholder="Last name" required aria-label="Last name" className={field} />
      <input name="email" type="email" placeholder="Email" required aria-label="Email" className={field} />
      <select name="role" defaultValue="NEGOTIATOR" aria-label="Role" className={field}><option value="NEGOTIATOR">Negotiator</option><option value="ADMIN">Admin</option></select>
      <button disabled={pending} className="rounded-full bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">{pending ? "Adding…" : "Add"}</button>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-5">{state.error}</p> : null}
      {state.added ? (
        <div role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 sm:col-span-5">
          <p className="mb-2">Added {state.added.email}. This link lets them choose a password and sign in.</p>
          <LinkBox link={state.added.link} note={state.added.emailed ? "Emailed to them too." : undefined} />
        </div>
      ) : null}
    </form>
  );
}
