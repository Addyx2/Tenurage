"use client";

import { useActionState } from "react";

import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

import { saveTenancyAction } from "./actions";

const legend = "col-span-full border-t border-slate-200 pt-5 text-[15px] font-semibold";

export function TenancyForm({ properties, initial = {}, tenancyId, dealId, propertyId, today }: { properties?: { id: string; address: string }[]; initial?: Record<string, string>; tenancyId?: string; dealId?: string; propertyId?: string; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveTenancyAction, {});
  const v = (name: string) => state.values?.[name] ?? initial[name] ?? "";
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <div>
      <label className={labelClass} htmlFor={name}>{label}</label>
      <input id={name} name={name} defaultValue={v(name)} aria-describedby={hint ? `${name}-hint` : undefined} {...props} className={`mt-1 ${inputClass}`} />
      {hint ? <p id={`${name}-hint`} className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
  const done = { type: "date", max: today };
  return (
    <form action={action} key={state.attempt} className="grid items-start gap-4 sm:grid-cols-2">
      {tenancyId ? <input type="hidden" name="recordId" value={tenancyId} /> : null}
      {dealId ? <input type="hidden" name="dealId" value={dealId} /> : null}
      {properties ? <div className="col-span-full"><label className={labelClass} htmlFor="propertyId">Property</label><select id="propertyId" name="propertyId" required defaultValue={v("propertyId")} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a property to let</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}</select></div> : null}
      <div className="col-span-full">{field("tenants", "Tenants", { required: true, maxLength: 300, placeholder: "Everyone named on the agreement" })}</div>
      {field("phone", "Phone (optional)", { type: "tel", maxLength: 30 })}
      {field("email", "Email (optional)", { type: "email", maxLength: 120 })}
      {field("startOn", "Starts", { type: "date", required: true })}
      <div className="grid grid-cols-2 gap-4">
        {field("rent", "Monthly rent", { required: true, inputMode: "numeric", placeholder: "£1,450" })}
        {field("rentDay", "Rent day", { type: "number", min: 1, max: 31 })}
      </div>
      {field("rentChangedOn", "Rent last went up (if it has)", done)}

      <h2 className={legend}>Before they sign</h2>
      {field("rightToRentOn", "Right to rent checked", done)}
      {field("rightToRentUntil", "Their right runs out (if it does)", { type: "date" })}
      {field("termsOn", "Written terms given", done, "For a tenancy from before May 2026: the day the Information Sheet was given.")}

      <h2 className={legend}>Deposit</h2>
      {field("deposit", "Amount", { inputMode: "decimal", placeholder: "£1,670, or 0 for none" })}
      {field("depositOn", "Received", done)}
      {field("protectedOn", "Protected", done)}
      {field("depositScheme", "Scheme and reference", { maxLength: 120 })}
      {field("depositInfoOn", "Details given to the tenant", done)}

      <div className="col-span-full border-t border-slate-200 pt-5"><DocumentField label="The agreement (optional)" initial={v("link")} source="legals" propertyId={propertyId} /></div>
      <div className="col-span-full"><label className={labelClass} htmlFor="notes">Notes (optional)</label><textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={v("notes")} className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="col-span-full text-sm text-red-700">{state.error}</p> : null}
      <div className="col-span-full"><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : tenancyId ? "Save" : "Add the tenancy"}</button></div>
    </form>
  );
}
