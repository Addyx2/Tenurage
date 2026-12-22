"use client";

import { useActionState } from "react";

import { saveCoverAction } from "@/app/(app)/properties/[id]/assets/actions";
import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";

export function CoverForm({ propertyId, initial }: { propertyId: string; initial: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveCoverAction, {});
  const field = (name: string, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label className={labelClass} htmlFor={`cover-${name}`}>{label}</label><input id={`cover-${name}`} name={name} maxLength={80} defaultValue={state.values?.[name] ?? initial[name] ?? ""} className={`mt-1 ${inputClass}`} {...more} /></div>
  );
  return (
    <form action={action} key={state.attempt} className="mt-4 grid gap-4">
      <input type="hidden" name="propertyId" value={propertyId} />
      {field("insurer", "Insurer", { maxLength: 120 })}
      {field("policyNumber", "Policy number")}
      {field("contents", "Contents sum", { inputMode: "decimal", placeholder: "15000" })}
      {field("buildings", "Buildings sum", { inputMode: "decimal", placeholder: "320000" })}
      {field("renewsOn", "Renews on", { type: "date" })}
      <DocumentField label="The policy (optional)" initial={state.values?.link ?? initial.link ?? ""} source="property" propertyId={propertyId} />
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      <div><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : "Save"}</button></div>
    </form>
  );
}
