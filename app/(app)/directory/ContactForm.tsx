"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { CONTACT_KINDS } from "@/lib/directory/kinds";
import type { FormState } from "@/lib/form-state";

import { saveContactAction } from "./actions";

/** Adds someone to the Directory, or edits them when `id` is given. */
export function ContactForm({ id, initial = {} }: { id?: string; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveContactAction, {});
  const v = (name: string, otherwise = "") => (state.values ? (state.values[name] ?? "") : (initial[name] ?? otherwise));
  const [marketing, setMarketing] = useState(v("marketing") === "on");
  const input = `mt-1 ${inputClass}`;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {id ? <input type="hidden" name="recordId" value={id} /> : null}
      <div><label className={labelClass} htmlFor="name">Name</label><input id="name" name="name" required maxLength={120} defaultValue={v("name")} className={input} /></div>
      <div><label className={labelClass} htmlFor="kind">What they are to you</label><select id="kind" name="kind" defaultValue={v("kind", "enquiry")} className={input}>{Object.entries(CONTACT_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
      <div><label className={labelClass} htmlFor="phone">Phone</label><input id="phone" name="phone" type="tel" maxLength={30} defaultValue={v("phone")} placeholder="07700 900123" className={input} /></div>
      <div><label className={labelClass} htmlFor="email">Email</label><input id="email" name="email" type="email" maxLength={120} defaultValue={v("email")} className={input} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="source">Where you got their details</label><input id="source" name="source" required maxLength={120} defaultValue={v("source")} placeholder="They rang the office" className={input} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={4} maxLength={2000} defaultValue={v("notes")} className={input} /><p className="mt-1 text-xs text-slate-500">Only what you need. They can ask to see it.</p></div>
      <div className="sm:col-span-2">
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="marketing" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} /> They&apos;ve agreed to marketing</label>
        {marketing ? <div className="mt-3"><label className={labelClass} htmlFor="marketingHow">How they agreed, and to what</label><input id="marketingHow" name="marketingHow" required maxLength={200} defaultValue={v("marketingHow")} placeholder="Ticked the box for texts on our website form" className={input} /></div> : null}
      </div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : id ? "Save changes" : "Add to the Directory"}</button></div>
    </form>
  );
}
