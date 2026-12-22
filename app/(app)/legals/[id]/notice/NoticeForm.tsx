"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";
import { addMonths, dayLabel, isDay } from "@/lib/compliance";
import type { FormState } from "@/lib/form-state";
import { earliestPossession, earliestRent, FORMS_URL, GROUNDS, GROUNDS_URL, nextRentDay, NOTICE_KINDS, type NoticeKind, type TenancyDates } from "@/lib/legals/rules";

import { saveNoticeAction } from "../../actions";

interface Props { tenancyId: string; facts: TenancyDates; today: string; unprotected: boolean }

export function NoticeForm(props: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveNoticeAction, {});
  return <Fields key={state.attempt ?? 0} {...props} state={state} action={action} pending={pending} />;
}

const HELP: Record<NoticeKind, React.ReactNode> = {
  RENT: <>Give the tenant <a href={FORMS_URL} target="_blank" rel="noreferrer" className="underline">Form 4A</a> first, then record it here.</>,
  POSSESSION: <>Give the tenant <a href={FORMS_URL} target="_blank" rel="noreferrer" className="underline">Form 3A</a> first, then record it here. Have a solicitor check it: a mistake can mean starting again.</>,
  TENANT: <>Two months is the usual notice, unless the agreement says less or the landlord agrees.</>,
};

function Fields({ tenancyId, facts, today, unprotected, state, action, pending }: Props & { state: FormState; action: (form: FormData) => void; pending: boolean }) {
  const v = state.values ?? {};
  const [kind, setKind] = useState<NoticeKind>((v.kind as NoticeKind) || "RENT");
  const [servedOn, setServedOn] = useState(v.servedOn || today);
  const [grounds, setGrounds] = useState<string[]>(v.grounds ? v.grounds.split(",") : []);
  const [picked, setPicked] = useState(v.effectiveOn ?? "");
  const known = isDay(servedOn);
  const earliest = !known ? "" : kind === "RENT" ? earliestRent(facts, servedOn) : kind === "POSSESSION" ? (grounds.length ? earliestPossession(grounds, servedOn, facts.startOn) : "") : addMonths(servedOn, 2);
  // A new rent starts with a rent period, so suggest the next rent day.
  const suggested = kind === "RENT" && earliest ? nextRentDay(earliest, facts.rentDay) : earliest;
  const hint = !suggested ? "Choose the grounds to see the earliest date." : kind === "RENT" ? `The earliest it can start is ${dayLabel(earliest)}. It should start on the first day of a rent period: ${dayLabel(suggested)} is your next rent day.` : kind === "POSSESSION" ? `The earliest for ${grounds.length === 1 ? "that ground" : "all of those grounds"} is ${dayLabel(earliest)}.` : `Two months from then is ${dayLabel(earliest)}.`;
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="tenancyId" value={tenancyId} />
      <fieldset>
        <legend className={labelClass}>What kind</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {(Object.keys(NOTICE_KINDS) as NoticeKind[]).map((k) => (
            <label key={k} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm has-[:checked]:border-slate-900">
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => { setKind(k); setPicked(""); }} className="mt-0.5" />
              <span><span className="block font-medium">{NOTICE_KINDS[k].label}</span><span className="block text-xs text-slate-500">{NOTICE_KINDS[k].short}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-slate-600">{HELP[kind]}</p>
      {kind === "POSSESSION" && unprotected ? <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">The deposit isn&apos;t recorded as protected. A court won&apos;t give the property back until it is.</p> : null}
      {kind === "POSSESSION" ? (
        <fieldset>
          <legend className={labelClass}>Grounds</legend>
          <div className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {GROUNDS.map((g) => (
              <label key={g.code} className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" name="grounds" value={g.code} checked={grounds.includes(g.code)} onChange={(e) => { setGrounds((now) => (e.target.checked ? [...now, g.code] : now.filter((c) => c !== g.code))); setPicked(""); }} className="mt-0.5" />
                <span><span className="font-medium">{g.code}</span> {g.label}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">These are the common ones, each with its own tests. <a href={GROUNDS_URL} target="_blank" rel="noreferrer" className="underline">Read the government&apos;s guide to all of them</a>.</p>
        </fieldset>
      ) : null}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {kind === "RENT" ? <div className="sm:col-span-2"><label className={labelClass} htmlFor="newRent">New monthly rent</label><input id="newRent" name="newRent" required inputMode="numeric" defaultValue={v.newRent} placeholder={`Now £${facts.rent.toLocaleString("en-GB")}`} className={`mt-1 ${inputClass}`} /></div> : null}
        <div><label className={labelClass} htmlFor="servedOn">{kind === "TENANT" ? "Day they gave it" : "Day you gave it"}</label><input id="servedOn" name="servedOn" type="date" required max={today} value={servedOn} onChange={(e) => { setServedOn(e.target.value); setPicked(""); }} className={`mt-1 ${inputClass}`} />{kind !== "TENANT" ? <p className="mt-1 text-xs text-slate-500">If it was posted, use the day it arrived.</p> : null}</div>
        <div><label className={labelClass} htmlFor="effectiveOn">{NOTICE_KINDS[kind].effective}</label><input id="effectiveOn" name="effectiveOn" type="date" required value={picked || suggested} onChange={(e) => setPicked(e.target.value)} aria-describedby="effective-hint" className={`mt-1 ${inputClass}`} /><p id="effective-hint" className="mt-1 text-xs text-slate-500">{hint}</p></div>
      </div>
      <div><label className={labelClass} htmlFor="link">Link to the notice (optional)</label><input id="link" name="link" type="url" placeholder="https://…" defaultValue={v.link} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor="notes">Notes (optional)</label><textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={v.notes} placeholder="How it was given, and who by" className={`mt-1 ${inputClass}`} /></div>
      {state.error && kind === v.kind ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      <button disabled={pending} className={buttonClass}>{pending ? "Saving…" : "Record it"}</button>
    </form>
  );
}
