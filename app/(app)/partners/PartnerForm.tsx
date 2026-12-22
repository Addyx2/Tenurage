"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { PARTNER_KINDS } from "@/lib/partners";

import { savePartnerAction, type FormState } from "./actions";

/** Adds a partner, or edits one when `id` is given. */
export function PartnerForm({ id, initial = {} }: { id?: string; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(savePartnerAction, {});
  const v = (name: string, otherwise = "") => state.values?.[name] ?? initial[name] ?? otherwise;
  const input = `mt-1 ${inputClass}`;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {id ? <input type="hidden" name="recordId" value={id} /> : null}
      <div><label className={labelClass} htmlFor="name">Firm, or their name</label><input id="name" name="name" required maxLength={120} defaultValue={v("name")} className={input} /></div>
      <div><label className={labelClass} htmlFor="kind">Type</label><select id="kind" name="kind" defaultValue={v("kind", "contractor")} className={input}>{Object.entries(PARTNER_KINDS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></div>
      <div><label className={labelClass} htmlFor="trade">What they do</label><input id="trade" name="trade" maxLength={80} defaultValue={v("trade")} placeholder="Gas engineer" className={input} /></div>
      <div><label className={labelClass} htmlFor="contact">Who to ask for</label><input id="contact" name="contact" maxLength={120} defaultValue={v("contact")} className={input} /></div>
      <div><label className={labelClass} htmlFor="phone">Phone</label><input id="phone" name="phone" type="tel" maxLength={30} defaultValue={v("phone")} placeholder="07700 900123" className={input} /></div>
      <div><label className={labelClass} htmlFor="email">Email</label><input id="email" name="email" type="email" maxLength={120} defaultValue={v("email")} className={input} /></div>
      <div><label className={labelClass} htmlFor="website">Website</label><input id="website" name="website" type="url" maxLength={300} defaultValue={v("website")} placeholder="https://" className={input} /></div>
      <div><label className={labelClass} htmlFor="areas">Areas they cover</label><input id="areas" name="areas" maxLength={300} defaultValue={v("areas")} placeholder="BS6, BS7" className={input} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={4} maxLength={2000} defaultValue={v("notes")} placeholder="Call-out charge, insurance, when they work" className={input} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : id ? "Save changes" : "Add partner"}</button></div>
    </form>
  );
}
