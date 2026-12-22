"use client";

import { useActionState, useState } from "react";

import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { AGREEMENT_KINDS } from "@/lib/legals/owners";

import { fieldsFor, FormEnd, legend } from "../fields";
import { saveAgreementAction } from "../owner-actions";

export interface AgreementProperty {
  id: string;
  address: string;
  market: string;
  /** Its recorded owner, who the agreement is most likely with. */
  ownerId: string | null;
}

/** Adds an agreement with a landlord or seller, or edits one, whose property stays as it is. */
export function AgreementForm({ agreementId, properties, landlords, initial, today }: { agreementId?: string; properties: AgreementProperty[]; landlords: { id: string; name: string; kind: string }[]; initial: Record<string, string>; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveAgreementAction, {});
  const { field, select, area, on, v } = fieldsFor(state, initial);
  const [propertyId, setPropertyId] = useState(initial.propertyId ?? "");
  const [landlordId, setLandlordId] = useState(initial.landlordId ?? "");
  const [kind, setKind] = useState(initial.kind ?? "");
  const market = properties.find((p) => p.id === propertyId)?.market;
  const kinds = Object.fromEntries(Object.entries(AGREEMENT_KINDS).filter(([, k]) => !market || k.market === market).map(([k, x]) => [k, x.label]));
  const pick = (id: string) => {
    const p = properties.find((x) => x.id === id);
    setPropertyId(id);
    if (p?.ownerId) setLandlordId(p.ownerId);
    if (p && kind && AGREEMENT_KINDS[kind]?.market !== p.market) setKind("");
  };
  const sale = market === "SALE";
  return (
    <form action={action} key={state.attempt} className="grid items-start gap-4 sm:grid-cols-2">
      {agreementId ? <><input type="hidden" name="recordId" value={agreementId} /><input type="hidden" name="propertyId" value={propertyId} /></> : (
        <div className="col-span-full"><label className={labelClass} htmlFor="propertyId">Property</label><select id="propertyId" name="propertyId" required value={propertyId} onChange={(e) => pick(e.target.value)} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}</select></div>
      )}
      {select("landlordId", sale ? "Seller" : "Landlord", Object.fromEntries(landlords.map((l) => [l.id, l.name])), { blank: "Choose who it's with", required: true, value: landlordId, onChange: (e) => setLandlordId(e.target.value) })}
      {select("kind", "What you do for them", kinds, { blank: "Choose", required: true, value: kind, onChange: (e) => setKind(e.target.value) })}

      <h2 className={legend}>Dates</h2>
      {field("startOn", "Starts", { type: "date", required: true })}
      {field("signedOn", "Signed (when it is)", { type: "date", max: today })}
      {field("fixedUntil", "Fixed until (if it is)", { type: "date" })}
      {field("noticeDays", "Notice to end it, in days", { type: "number", min: 0, max: 730 })}
      {landlords.find((l) => l.id === landlordId)?.kind === "COMPANY" ? null : <div className="col-span-full"><label className="flex items-start gap-2 text-sm"><input type="checkbox" name="signedAway" defaultChecked={on("signedAway")} className="mt-0.5" /> Signed online or away from your office. A person then has 14 days to cancel.</label></div>}

      <h2 className={legend}>Your fee, including VAT</h2>
      {field("fee", sale ? "Percent of the price" : "Percent of the rent", { inputMode: "decimal", placeholder: sale ? "1.8" : "14.4" })}
      {field("feeFixed", "Fixed fee (if there is one)", { inputMode: "decimal", placeholder: "£350" })}
      {kind === "MANAGED" ? field("repairLimit", "Repairs you can approve without asking", { inputMode: "decimal", placeholder: "£250" }) : null}

      <div className="col-span-full border-t border-slate-200 pt-5"><DocumentField label="The agreement (optional)" initial={v("link")} source="legals" propertyId={propertyId || undefined} /></div>
      {area("notes", "Notes (optional)")}
      <FormEnd error={state.error} pending={pending} label={agreementId ? "Save" : "Add the agreement"} button={buttonClass} />
    </form>
  );
}
