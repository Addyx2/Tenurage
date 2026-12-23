"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import type { FormState } from "./actions";
import type { Choice } from "./EventForm";
import { addViewingAction } from "./viewing-actions";

/** Books someone in to view a property, at any time. */
export function ViewingForm({ initial, properties, applicants }: { initial: Record<string, string>; properties: Choice[]; applicants: Choice[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addViewingAction, {});
  const v = (name: string, otherwise = "") => state.values?.[name] ?? initial[name] ?? otherwise;
  const input = `mt-1 ${inputClass}`;
  const pick = (name: string, label: string, choices: Choice[]) => (
    <div><label className={labelClass} htmlFor={name}>{label}</label><select id={name} name={name} required defaultValue={v(name)} className={input}><option value="" disabled>Choose</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
  );
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {pick("propertyId", "Property", properties)}
      {pick("applicantId", "Who's viewing", applicants)}
      <div><label className={labelClass} htmlFor="day">Day</label><input id="day" name="day" type="date" required defaultValue={v("day")} className={input} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className={labelClass} htmlFor="from">From</label><input id="from" name="from" type="time" required defaultValue={v("from", "10:00")} className={input} /></div>
        <div><label className={labelClass} htmlFor="to">To</label><input id="to" name="to" type="time" required defaultValue={v("to", "10:20")} className={input} /></div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2"><input type="checkbox" name="text" defaultChecked={!state.values || state.values.text === "on"} /> Text them to confirm</label>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Booking…" : "Book viewing"}</button></div>
    </form>
  );
}
