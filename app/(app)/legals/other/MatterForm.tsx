"use client";

import { useActionState } from "react";

import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { MATTER_KINDS } from "@/lib/legals/owners";

import { fieldsFor, FormEnd } from "../fields";
import { saveMatterAction } from "../owner-actions";

export function MatterForm({ matterId, properties, landlords, initial = {} }: { matterId?: string; properties: { id: string; address: string }[]; landlords: { id: string; name: string }[]; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveMatterAction, {});
  const { field, select, area, v } = fieldsFor(state, initial);
  return (
    <form action={action} key={state.attempt} className="grid items-start gap-4 sm:grid-cols-2">
      {matterId ? <input type="hidden" name="recordId" value={matterId} /> : null}
      {field("title", "Name", { required: true, maxLength: 160, placeholder: "Deposit dispute, flat 2" })}
      {select("kind", "What it is", MATTER_KINDS, { blank: "Choose", required: true })}
      {select("propertyId", "Property (optional)", Object.fromEntries(properties.map((p) => [p.id, p.address])), { blank: "None" })}
      {select("landlordId", "Landlord (optional)", Object.fromEntries(landlords.map((l) => [l.id, l.name])), { blank: "None" })}
      {field("nextOn", "Next date (optional)", { type: "date" })}
      {field("nextWhat", "What happens then", { maxLength: 160, placeholder: "Send our evidence" })}
      {field("reference", "Reference (optional)", { maxLength: 80, placeholder: "Claim or policy number" })}
      <div className="col-span-full"><DocumentField label="The documents (optional)" initial={v("link")} source="legals" /></div>
      {area("notes", "Notes (optional)", { rows: 4, maxLength: 4000 })}
      <FormEnd error={state.error} pending={pending} label={matterId ? "Save" : "Add"} button={buttonClass} />
    </form>
  );
}
