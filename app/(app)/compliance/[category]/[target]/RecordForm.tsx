"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { KINDS, type Kind } from "@/lib/compliance";

import { saveRecordAction, type RecordState } from "../../actions";

export function RecordForm({ kind, propertyId, today }: { kind: Kind; propertyId: string | null; today: string }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(saveRecordAction, {});
  // A failed save hands the values back; the key makes the fields take them.
  return <Fields key={state.attempt ?? 0} {...{ kind, propertyId, today, state, action, pending }} />;
}

function Fields({ kind, propertyId, today, state, action, pending }: { kind: Kind; propertyId: string | null; today: string; state: RecordState; action: (form: FormData) => void; pending: boolean }) {
  const info = KINDS[kind];
  const v = state.values ?? {};
  const [skip, setSkip] = useState(!!v.notNeeded);
  const [rating, setRating] = useState(v.rating ?? "");
  const hint = kind === "gas" ? "Leave blank for 12 months. If the check was up to two months early, the old date is kept." : info.months ? `Leave blank for ${info.months === 12 ? "a year" : `${info.months / 12} years`}.` : null;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      {propertyId ? <input type="hidden" name="propertyId" value={propertyId} /> : null}
      {state.error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{state.error}</p> : null}
      {skip ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="issuedOn" className={labelClass}>{info.issued}</label><input id="issuedOn" name="issuedOn" type="date" required max={info.past ? today : undefined} defaultValue={v.issuedOn} className={`mt-1 ${inputClass}`} /></div>
            <div><label htmlFor="expiresOn" className={labelClass}>{info.expires}</label><input id="expiresOn" name="expiresOn" type="date" required={info.expiryRequired} defaultValue={v.expiresOn} aria-describedby={hint ? "expires-hint" : undefined} className={`mt-1 ${inputClass}`} />{hint ? <p id="expires-hint" className="mt-1 text-xs text-slate-500">{hint}</p> : null}</div>
          </div>
          {kind === "epc" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="rating" className={labelClass}>Energy rating</label><select id="rating" name="rating" required value={rating} onChange={(e) => setRating(e.target.value)} className={`mt-1 ${inputClass}`}><option value="" disabled>Choose</option>{[..."ABCDEFG"].map((r) => <option key={r}>{r}</option>)}</select></div>
              {rating > "E" ? <div><label htmlFor="exemptUntil" className={labelClass}>Registered exemption ends (if there is one)</label><input id="exemptUntil" name="exemptUntil" type="date" defaultValue={v.exemptUntil} className={`mt-1 ${inputClass}`} /></div> : null}
            </div>
          ) : null}
          <div><label htmlFor="reference" className={labelClass}>{info.reference} (optional)</label><input id="reference" name="reference" maxLength={120} defaultValue={v.reference} className={`mt-1 ${inputClass}`} /></div>
        </>
      )}
      <div><label htmlFor="link" className={labelClass}>Link to the document (optional)</label><input id="link" name="link" type="url" placeholder="https://…" defaultValue={v.link} className={`mt-1 ${inputClass}`} /><p className="mt-1 text-xs text-slate-500">Where you already keep it, such as Google Drive or SharePoint.</p></div>
      <div><label htmlFor="notes" className={labelClass}>{skip ? "Why there's nothing to track" : "Notes (optional)"}</label><textarea id="notes" name="notes" rows={2} maxLength={1000} required={skip} defaultValue={v.notes} className={`mt-1 ${inputClass}`} /></div>
      <label className="flex items-start gap-3 text-sm text-slate-700"><input type="checkbox" name="notNeeded" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="mt-0.5" /> <span>{info.skip}</span></label>
      <button disabled={pending} className={buttonClass}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
