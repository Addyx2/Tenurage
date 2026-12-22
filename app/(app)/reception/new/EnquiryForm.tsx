"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { addEnquiryAction, type FormState } from "../actions";

export function EnquiryForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addEnquiryAction, {});
  const v = (name: string, otherwise = "") => state.values?.[name] ?? otherwise;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      <div><label className={labelClass} htmlFor="source">How it came in</label><select id="source" name="source" defaultValue={v("source", "phone")} className={`mt-1 ${inputClass}`}><option value="phone">Phone call</option><option value="email">Email</option><option value="walk_in">Walk-in</option><option value="website">Website</option><option value="rightmove">Rightmove</option><option value="zoopla">Zoopla</option><option value="other">Other</option></select></div>
      <div><label className={labelClass} htmlFor="name">Name</label><input id="name" name="name" maxLength={120} defaultValue={v("name")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="phone">Phone</label><input id="phone" name="phone" type="tel" defaultValue={v("phone")} placeholder="07700 900123" className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={v("email")} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="message">What they said</label><textarea id="message" name="message" required rows={5} maxLength={4000} defaultValue={v("message")} className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Paste an email, or note down a call. Name the property if they did.</p></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Adding…" : "Add to Reception"}</button></div>
    </form>
  );
}
