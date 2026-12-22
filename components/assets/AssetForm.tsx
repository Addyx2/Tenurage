"use client";

import { useActionState } from "react";

import { saveAssetAction } from "@/app/(app)/properties/[id]/assets/actions";
import { DocumentField } from "@/components/files/DocumentField";
import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { OWNERS } from "@/lib/assets/rules";
import type { FormState } from "@/lib/form-state";
import { CATEGORIES, CONDITIONS, ROOM_NAMES } from "@/lib/walkthroughs/rules";

/** Adds an asset, or changes one when it has an id. */
export function AssetForm({ propertyId, assetId, rooms, initial = {} }: { propertyId: string; assetId?: string; rooms: string[]; initial?: Record<string, string> }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveAssetAction, {});
  const v = (name: string, otherwise = "") => state.values?.[name] ?? initial[name] ?? otherwise;
  const input = (name: string, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label className={labelClass} htmlFor={name}>{label}</label><input id={name} name={name} defaultValue={v(name)} maxLength={80} className={`mt-1 ${inputClass}`} {...more} /></div>
  );
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="propertyId" value={propertyId} />
      {assetId ? <input type="hidden" name="recordId" value={assetId} /> : null}
      <div className="sm:col-span-2">{input("name", "What it is", { required: true, maxLength: 120, placeholder: "Combi boiler" })}</div>
      <div><label className={labelClass} htmlFor="category">Kind</label><select id="category" name="category" defaultValue={v("category", "appliance")} className={`mt-1 ${inputClass}`}>{Object.entries(CATEGORIES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
      {input("room", "Room", { maxLength: 60, list: "rooms", placeholder: "Kitchen" })}
      <datalist id="rooms">{[...new Set([...rooms, ...ROOM_NAMES])].map((r) => <option key={r} value={r} />)}</datalist>
      {input("brand", "Make (optional)", { placeholder: "Worcester Bosch" })}
      {input("model", "Model (optional)")}
      {input("serial", "Serial number (optional)")}
      {input("quantity", "How many", { type: "number", min: 1, max: 500, defaultValue: v("quantity", "1") })}
      {input("condition", "Condition (optional)", { maxLength: 300, list: "conditions", placeholder: "Good" })}
      <datalist id="conditions">{CONDITIONS.map((c) => <option key={c} value={c} />)}</datalist>
      <div><label className={labelClass} htmlFor="belongsTo">Belongs to</label><select id="belongsTo" name="belongsTo" defaultValue={v("belongsTo", "landlord")} className={`mt-1 ${inputClass}`}>{Object.entries(OWNERS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
      {input("boughtOn", "Bought or fitted (optional)", { type: "date" })}
      {input("warrantyUntil", "Guarantee ends (optional)", { type: "date" })}
      {input("serviceDueOn", "Next service (optional)", { type: "date" })}
      <div>{input("lifeYears", "Years one lasts (optional)", { type: "number", min: 1, max: 99 })}<p className="mt-1 text-xs text-slate-500">Blank uses the deposit scheme&apos;s guide, where it covers it.</p></div>
      <div><label className={labelClass} htmlFor="fixed">Fixed to the building</label><select id="fixed" name="fixed" defaultValue={v("fixed")} className={`mt-1 ${inputClass}`}>{assetId ? null : <option value="">Go by its kind</option>}<option value="no">No, it&apos;s contents</option><option value="yes">Yes</option></select></div>
      {assetId ? null : input("price", "Price new, for one (optional)", { inputMode: "decimal", maxLength: 12, placeholder: "349.99" })}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor="details">Worth knowing (optional)</label><textarea id="details" name="details" rows={3} maxLength={2000} defaultValue={v("details")} placeholder="Where the stopcock is, how to reset it" className={`mt-1 ${inputClass}`} /></div>
      <div className="sm:col-span-2"><DocumentField label="Receipt, guarantee or manual (optional)" initial={v("link")} source="property" propertyId={propertyId} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : assetId ? "Save" : "Add it"}</button></div>
    </form>
  );
}
