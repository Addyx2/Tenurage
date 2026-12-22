"use client";

import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { KINDS } from "@/lib/walkthroughs/rules";

import { createAction } from "../actions";

export function NewForm({ properties, propertyId }: { properties: { id: string; address: string }[]; propertyId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createAction, {});
  return (
    <form action={action} key={state.attempt} className="grid gap-5">
      <div><label className={labelClass} htmlFor="propertyId">Property</label><select id="propertyId" name="propertyId" required defaultValue={state.values?.propertyId ?? propertyId} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a property</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}</select></div>
      <fieldset>
        <legend className={labelClass}>What it&apos;s for</legend>
        <div className="mt-2 grid gap-2">
          {Object.entries(KINDS).map(([key, k]) => (
            <label key={key} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm has-[:checked]:border-slate-900">
              <input type="radio" name="kind" value={key} required defaultChecked={state.values?.kind === key} className="mt-0.5" />
              <span><span className="block font-medium">{k.label}</span><span className="block text-xs text-slate-500">{k.help}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      <div><button disabled={pending} className={buttonClass}>{pending ? "Starting…" : "Start"}</button></div>
    </form>
  );
}
