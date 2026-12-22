"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { money } from "@/lib/matching";

import { recordOfferAction } from "./actions";

interface Props {
  properties: { id: string; address: string; market: string; price: number }[];
  applicants: { id: string; name: string; market: string }[];
  initial: Record<string, string>;
  enquiryId?: string;
  today: string;
}

export function OfferForm(props: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(recordOfferAction, {});
  return <Fields key={state.attempt ?? 0} {...props} state={state} action={action} pending={pending} />;
}

function Fields({ properties, applicants, initial, enquiryId, today, state, action, pending }: Props & { state: FormState; action: (form: FormData) => void; pending: boolean }) {
  const v = (name: string) => state.values?.[name] ?? initial[name] ?? "";
  const [propertyId, setPropertyId] = useState(v("propertyId"));
  const [applicantId, setApplicantId] = useState(v("applicantId"));
  const property = properties.find((p) => p.id === propertyId);
  const people = applicants.filter((a) => !property || a.market === property.market || a.id === applicantId);
  const pick = (market: string) => properties.filter((p) => p.market === market).map((p) => <option key={p.id} value={p.id}>{p.address}</option>);
  return (
    <form action={action} className="grid items-start gap-4 sm:grid-cols-2">
      {enquiryId ? <input type="hidden" name="enquiryId" value={enquiryId} /> : null}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="propertyId">Property</label><select id="propertyId" name="propertyId" required value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a property</option><optgroup label="To let">{pick("LET")}</optgroup><optgroup label="For sale">{pick("SALE")}</optgroup></select></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="applicantId">Who made it</label><select id="applicantId" name="applicantId" value={applicantId} onChange={(e) => setApplicantId(e.target.value)} className={`mt-1 ${inputClass}`}><option value="">Someone who isn&apos;t an applicant</option>{people.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
      {!applicantId ? (
        <>
          <div className="sm:col-span-2"><label className={labelClass} htmlFor="name">Their name</label><input id="name" name="name" required maxLength={120} defaultValue={v("name")} className={`mt-1 ${inputClass}`} /></div>
          <div><label className={labelClass} htmlFor="phone">Phone (optional)</label><input id="phone" name="phone" type="tel" maxLength={30} defaultValue={v("phone")} className={`mt-1 ${inputClass}`} /></div>
          <div><label className={labelClass} htmlFor="email">Email (optional)</label><input id="email" name="email" type="email" maxLength={120} defaultValue={v("email")} className={`mt-1 ${inputClass}`} /></div>
        </>
      ) : null}
      <div><label className={labelClass} htmlFor="amount">{property?.market === "LET" ? "Monthly rent offered" : "Offer"}</label><input id="amount" name="amount" required inputMode="numeric" defaultValue={v("amount")} placeholder={property ? money(property.price, property.market) : "£"} className={`mt-1 ${inputClass}`} />{property ? <p className="mt-1 text-xs text-slate-500">{property.market === "LET" ? `Advertised at ${money(property.price, "LET")}, which is the most you can accept.` : `Asking price ${money(property.price, "SALE")}.`}</p> : null}</div>
      <div><label className={labelClass} htmlFor="offeredOn">Came in on</label><input id="offeredOn" name="offeredOn" type="date" required max={today} defaultValue={v("offeredOn") || today} className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="conditions">What comes with it (optional)</label><textarea id="conditions" name="conditions" rows={3} maxLength={2000} defaultValue={v("conditions")} placeholder={property?.market === "LET" ? "Move-in date, who's moving in, pets" : "Chain, mortgage or cash, when they want to move"} className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : "Record the offer"}</button></div>
    </form>
  );
}
