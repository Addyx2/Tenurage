"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { LANDLORD_KINDS } from "@/lib/legals/owners";

import { fieldsFor, FormEnd, legend } from "../fields";
import { saveLandlordAction } from "../owner-actions";

/** Adds a landlord or seller, or edits one when `landlordId` is given. */
export function LandlordForm({ landlordId, propertyId, initial = {}, today }: { landlordId?: string; propertyId?: string; initial?: Record<string, string>; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveLandlordAction, {});
  const { field, select, area, on, v } = fieldsFor(state, initial);
  const [kind, setKind] = useState(initial.kind ?? "PERSON");
  const [abroad, setAbroad] = useState(on("abroad"));
  const company = kind === "COMPANY";
  return (
    <form action={action} key={state.attempt} className="grid items-start gap-4 sm:grid-cols-2">
      {landlordId ? <input type="hidden" name="recordId" value={landlordId} /> : null}
      {propertyId ? <input type="hidden" name="propertyId" value={propertyId} /> : null}
      {select("kind", "Type", LANDLORD_KINDS, { value: kind, onChange: (e) => setKind(e.target.value) })}
      {field("name", company ? "Company name" : "Full name", { required: true, maxLength: 200, autoComplete: "off" }, "As it is on the title.")}
      {company ? <>{field("companyNumber", "Company number (optional)", { maxLength: 20, placeholder: "01234567" })}{field("contact", "Who to ask for (optional)", { maxLength: 120 })}</> : null}
      {field("phone", "Phone (optional)", { type: "tel", maxLength: 30, placeholder: "07700 900123" })}
      {field("email", "Email (optional)", { type: "email", maxLength: 120 })}
      <div className="col-span-full"><label className={labelClass} htmlFor="address">Address for post (optional)</label><textarea id="address" name="address" rows={2} maxLength={400} defaultValue={v("address")} className={`mt-1 ${inputClass}`} /></div>

      <h2 className={legend}>Checks</h2>
      {field("identityOn", "Identity checked", { type: "date", max: today }, "Against the UK sanctions list too.")}
      <div className="col-span-full"><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="abroad" checked={abroad} onChange={(e) => setAbroad(e.target.checked)} /> They usually live outside the UK</label></div>
      {abroad ? field("taxApproval", "HMRC approval reference (if they have it)", { maxLength: 80 }, "HMRC's letter saying you can pay their rent without taking tax off.") : null}

      {area("notes", "Notes (optional)")}
      <FormEnd error={state.error} pending={pending} label={landlordId ? "Save" : "Add"} button={buttonClass} />
    </form>
  );
}
