"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { uploadStatementAction, type StatementState } from "../actions";

export function StatementForm({ accounts, from, today }: { accounts: { id: string; name: string }[]; from: string; today: string }) {
  const [state, action, pending] = useActionState<StatementState, FormData>(uploadStatementAction, {});
  return (
    <form action={action} className="mt-4 grid gap-4 sm:grid-cols-2">
      {accounts.length ? (
        <div className="sm:col-span-2"><label htmlFor="accountId" className={labelClass}>Account</label><select id="accountId" name="accountId" className={`mt-1 ${inputClass}`}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="">A new account</option></select></div>
      ) : null}
      <div className="sm:col-span-2"><label htmlFor="name" className={labelClass}>{accounts.length ? "Name, if it's a new account" : "Account name"}</label><input id="name" name="name" maxLength={80} placeholder="Client account" className={`mt-1 ${inputClass}`} /></div>
      <div><label htmlFor="from" className={labelClass}>Statement from</label><input id="from" name="from" type="date" required max={today} defaultValue={from} className={`mt-1 ${inputClass}`} /></div>
      <div><label htmlFor="to" className={labelClass}>To</label><input id="to" name="to" type="date" required max={today} defaultValue={today} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label htmlFor="file" className={labelClass}>CSV file</label><input id="file" name="file" type="file" accept=".csv,text/csv" required className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Use the same days you chose at your bank. Only money coming in is kept.</p></div>
      <div className="sm:col-span-2"><button disabled={pending} className={buttonClass}>{pending ? "Reading…" : "Upload statement"}</button></div>
      {state.error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      {state.ok ? <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 sm:col-span-2">{state.ok}</p> : null}
    </form>
  );
}
