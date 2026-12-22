"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { savePropertyAction, type FormState } from "./actions";

/** Adds a property, or edits one when `id` is given. What was typed is kept when something needs fixing. */
export function PropertyForm({ id, initial = {} }: { id?: string; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(savePropertyAction, {});
  const v = (name: string, otherwise = "") => state.values?.[name] ?? initial[name] ?? otherwise;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {id ? <input type="hidden" name="recordId" value={id} /> : null}
      <div><label className={labelClass} htmlFor="market">For</label><select id="market" name="market" defaultValue={v("market", "LET")} className={`mt-1 ${inputClass}`}><option value="LET">To let</option><option value="SALE">For sale</option></select></div>
      <div><label className={labelClass} htmlFor="kind">Type</label><select id="kind" name="kind" defaultValue={v("kind", "flat")} className={`mt-1 ${inputClass}`}><option value="flat">Flat</option><option value="house">House</option><option value="bungalow">Bungalow</option><option value="other">Other</option></select></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="address">Address</label><input id="address" name="address" required maxLength={200} defaultValue={v("address")} placeholder="Flat 2, 14 Cotham Hill, Bristol" className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="postcode">Postcode</label><input id="postcode" name="postcode" required defaultValue={v("postcode")} placeholder="BS6 5QX" className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="bedrooms">Bedrooms</label><input id="bedrooms" name="bedrooms" type="number" min={0} max={20} required defaultValue={v("bedrooms", "2")} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="price">Price, or rent per month (£)</label><input id="price" name="price" type="number" min={1} required defaultValue={v("price")} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="summary">Summary</label><textarea id="summary" name="summary" rows={id ? 6 : 3} maxLength={2000} defaultValue={v("summary")} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="features">Features (one per line)</label><textarea id="features" name="features" rows={id ? 5 : 3} maxLength={1000} defaultValue={v("features")} placeholder={"Garden\nOff-street parking"} className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : id ? "Save changes" : "Add property"}</button></div>
    </form>
  );
}
