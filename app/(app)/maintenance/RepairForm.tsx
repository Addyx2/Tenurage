"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { URGENCIES } from "@/lib/maintenance/rules";

import { saveRepairAction } from "./actions";

export function RepairForm({ properties, initial = {}, repairId, enquiryId }: { properties: { id: string; address: string }[]; initial?: Record<string, string>; repairId?: string; enquiryId?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveRepairAction, {});
  const v = (name: string) => state.values?.[name] ?? initial[name] ?? "";
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      {repairId ? <input type="hidden" name="recordId" value={repairId} /> : null}
      {enquiryId ? <input type="hidden" name="enquiryId" value={enquiryId} /> : null}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="propertyId">Property</label><select id="propertyId" name="propertyId" required defaultValue={v("propertyId")} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}</select></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="title">What&apos;s wrong</label><input id="title" name="title" required maxLength={120} defaultValue={v("title")} placeholder="Boiler won't light" className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="details">Details (optional)</label><textarea id="details" name="details" rows={4} maxLength={4000} defaultValue={v("details")} placeholder="Where it is, when it started, how to get in" className={`mt-1 ${inputClass}`} /></div>
      <fieldset className="sm:col-span-2">
        <legend className={labelClass}>How urgent</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {Object.entries(URGENCIES).map(([key, u]) => (
            <label key={key} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm has-[:checked]:border-slate-900">
              <input type="radio" name="urgency" value={key} required defaultChecked={(v("urgency") || "ROUTINE") === key} className="mt-0.5" />
              <span><span className="block font-medium">{u.label}</span><span className="block text-xs text-slate-500">{u.help}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="reporterName">Who reported it</label><input id="reporterName" name="reporterName" maxLength={120} defaultValue={v("reporterName")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="reporterPhone">Their phone</label><input id="reporterPhone" name="reporterPhone" type="tel" maxLength={30} defaultValue={v("reporterPhone")} placeholder="07700 900123" className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="reporterEmail">Their email</label><input id="reporterEmail" name="reporterEmail" type="email" maxLength={120} defaultValue={v("reporterEmail")} className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : repairId ? "Save" : "Log the repair"}</button></div>
    </form>
  );
}
