"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { MarketingFields } from "@/components/MarketingFields";

import { saveApplicantAction, type FormState } from "./actions";

/** Adds an applicant for a listing, or edits one when `id` is given. What was typed is kept when something needs fixing. */
export function ApplicantForm({ id, enquiryId, contactId, listings = [], initial = {} }: { id?: string; enquiryId?: string; contactId?: string; listings?: { id: string; label: string }[]; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveApplicantAction, {});
  const v = (name: string, otherwise = "") => (state.values ? state.values[name] : initial[name]) ?? otherwise;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {id ? <input type="hidden" name="recordId" value={id} /> : null}
      {contactId ? <input type="hidden" name="contactId" value={contactId} /> : null}
      {enquiryId ? <input type="hidden" name="enquiryId" value={enquiryId} /> : null}
      {id ? null : (
        <div className="sm:col-span-2"><label className={labelClass} htmlFor="listingId">Listing</label><select id="listingId" name="listingId" required defaultValue={v("listingId")} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose the listing they&apos;re interested in</option>{listings.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></div>
      )}
      <div><label className={labelClass} htmlFor="firstName">First name</label><input id="firstName" name="firstName" required defaultValue={v("firstName")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="lastName">Last name</label><input id="lastName" name="lastName" required defaultValue={v("lastName")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="phone">Mobile</label><input id="phone" name="phone" type="tel" defaultValue={v("phone")} placeholder="07700 900123" className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Swarmp Push texts them on this number.</p></div>
      <div><label className={labelClass} htmlFor="email">Email</label><input id="email" name="email" type="email" defaultValue={v("email")} className={`mt-1 ${inputClass}`} /></div>
      {id ? <div><label className={labelClass} htmlFor="market">Looking to</label><select id="market" name="market" defaultValue={v("market", "LET")} className={`mt-1 ${inputClass}`}><option value="LET">Rent</option><option value="SALE">Buy</option></select></div> : null}
      <div><label className={labelClass} htmlFor="minBedrooms">At least … bedrooms</label><input id="minBedrooms" name="minBedrooms" type="number" min={0} max={20} required defaultValue={v("minBedrooms", "1")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="maxPrice">Budget (£, or rent per month)</label><input id="maxPrice" name="maxPrice" type="number" min={1} required defaultValue={v("maxPrice")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="areas">Areas</label><input id="areas" name="areas" defaultValue={v("areas")} placeholder="BS6, BS7, Clifton" className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Postcode districts or towns. Leave empty for anywhere.</p></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={id ? 4 : 2} maxLength={1000} defaultValue={v("notes")} className={`mt-1 ${inputClass}`} /></div>
      {id ? null : <MarketingFields agreed={v("marketing") === "on"} how={v("marketingHow")} />}
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button type="submit" disabled={pending} className={buttonClass}>{pending ? "Saving…" : id ? "Save changes" : "Add applicant"}</button></div>
    </form>
  );
}
