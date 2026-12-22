"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { saveEventAction, type FormState } from "./actions";

export interface Choice {
  id: string;
  label: string;
}

/** Adds an appointment, or edits one when `id` is given. */
export function EventForm({ id, initial = {}, properties, partners, people }: { id?: string; initial?: Record<string, string>; properties: Choice[]; partners: Choice[]; people: Choice[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveEventAction, {});
  const [allDay, setAllDay] = useState(!!initial.allDay);
  const v = (name: string, otherwise = "") => state.values?.[name] ?? initial[name] ?? otherwise;
  const input = `mt-1 ${inputClass}`;
  const pick = (name: string, label: string, none: string, choices: Choice[]) => (
    <div><label className={labelClass} htmlFor={name}>{label}</label><select id={name} name={name} defaultValue={v(name)} className={input}><option value="">{none}</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
  );
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {id ? <input type="hidden" name="recordId" value={id} /> : null}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="title">What it is</label><input id="title" name="title" required maxLength={120} defaultValue={v("title")} placeholder="Valuation, check-in, contractor visit" className={input} /></div>
      <div><label className={labelClass} htmlFor="day">Day</label><input id="day" name="day" type="date" required defaultValue={v("day")} className={input} /><label className="mt-2 flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="allDay" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day</label></div>
      {allDay ? <div className="hidden sm:block" /> : (
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelClass} htmlFor="from">From</label><input id="from" name="from" type="time" required defaultValue={v("from", "10:00")} className={input} /></div>
          <div><label className={labelClass} htmlFor="to">To</label><input id="to" name="to" type="time" required defaultValue={v("to", "10:30")} className={input} /></div>
        </div>
      )}
      {pick("userId", "Who's going", "Whole office", people)}
      {pick("propertyId", "Property", "None", properties)}
      {pick("partnerId", "Partner", "None", partners)}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={v("notes")} className={input} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : id ? "Save changes" : "Add to Calendar"}</button></div>
    </form>
  );
}
