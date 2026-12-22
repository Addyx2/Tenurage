"use client";

import { useActionState, useState } from "react";
import { Plus, X } from "lucide-react";

import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { CONSENTS, HELD, isLeasehold, MOST_OWNERS, TENURES } from "@/lib/legals/owners";

import { fieldsFor, FormEnd, legend } from "../../fields";
import { saveOwnershipAction } from "../../owner-actions";

export interface OwnerRow {
  landlordId: string;
  share: string;
}

/** Who owns a property and how. Shares are asked for once there's more than one owner. */
export function OwnershipForm({ propertyId, market, landlords, owners, initial, today }: { propertyId: string; market: string; landlords: { id: string; name: string }[]; owners: OwnerRow[]; initial: Record<string, string>; today: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveOwnershipAction, {});
  const { field, select, area, v } = fieldsFor(state, initial);
  const [rows, setRows] = useState(owners.map((o, key) => ({ ...o, key })));
  const [held, setHeld] = useState(initial.held === "COMMON" ? "COMMON" : "JOINT");
  const [tenure, setTenure] = useState(initial.tenure ?? "");
  const change = (key: number, part: Partial<OwnerRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const several = rows.length > 1;
  const common = several && held === "COMMON";
  return (
    <form action={action} key={state.attempt} className="grid items-start gap-4 sm:grid-cols-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      <fieldset className="col-span-full space-y-2">
        <legend className={labelClass}>{several ? "Owners" : "Owner"}</legend>
        {rows.map((r, i) => (
          <div key={r.key} className="flex items-center gap-2">
            <select name={`owner${i}`} aria-label={`Owner ${i + 1}`} required value={r.landlordId} onChange={(e) => change(r.key, { landlordId: e.target.value })} className={inputClass}>
              <option value="" disabled>Choose a landlord</option>
              {landlords.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            {common ? <input name={`share${i}`} aria-label={`Owner ${i + 1}'s share, percent`} inputMode="decimal" placeholder="Share %" value={r.share} onChange={(e) => change(r.key, { share: e.target.value })} className={`${inputClass} max-w-28`} /> : null}
            {several ? <button type="button" aria-label={`Remove owner ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))} className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X className="h-4 w-4" /></button> : null}
          </div>
        ))}
        {rows.length < MOST_OWNERS ? <button type="button" onClick={() => setRows((all) => [...all, { landlordId: "", share: "", key: Math.max(0, ...all.map((r) => r.key)) + 1 }])} className="inline-flex items-center gap-1.5 py-1 text-sm font-medium"><Plus className="h-4 w-4" /> Another owner</button> : null}
      </fieldset>
      {several ? <div className="col-span-full">{select("held", "How they own it together", { JOINT: HELD.JOINT, COMMON: HELD.COMMON }, { value: held, onChange: (e) => setHeld(e.target.value) }, held === "JOINT" ? "Equally. If one dies, it passes to the others." : "Each has a share of their own. Leave the shares blank to split it evenly.")}</div> : null}

      <h2 className={legend}>The title</h2>
      {select("tenure", "Tenure", TENURES, { blank: "Not known yet", value: tenure, onChange: (e) => setTenure(e.target.value) })}
      {field("titleNumber", "Title number", { maxLength: 40, placeholder: "AV123456" })}
      {field("provedOn", "Proof seen", { type: "date", max: today }, "The day you checked the title register.")}
      {isLeasehold(tenure) ? <>{field("leaseEndsOn", "Lease ends", { type: "date" })}{field("freeholder", "Freeholder or managing agent", { maxLength: 200 })}</> : null}

      {market === "LET" ? (
        <>
          <h2 className={legend}>Consent to let</h2>
          {select("lenderConsent", "Mortgage lender", CONSENTS, { blank: "Not known yet" })}
          {isLeasehold(tenure) ? select("freeholderConsent", "Freeholder", CONSENTS, { blank: "Not known yet" }) : null}
        </>
      ) : null}

      <div className="col-span-full border-t border-slate-200 pt-5"><DocumentField label="The title documents (optional)" initial={v("link")} source="legals" propertyId={propertyId} /></div>
      {area("notes", "Notes (optional)")}
      <FormEnd error={state.error} pending={pending} label="Save" button={buttonClass} />
    </form>
  );
}
