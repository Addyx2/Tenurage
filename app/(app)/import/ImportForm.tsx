"use client";

import Link from "next/link";
import { useActionState } from "react";

import { buttonClass, inputClass, labelClass } from "@/components/ui";

import { importAction, type ImportKind, type ImportState } from "./actions";

export function ImportForm({ kind, template }: { kind: ImportKind; template: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importAction, {});
  const r = state.result;
  const people = kind === "applicants";
  const what = kind === "certificates" ? "expiry dates" : kind;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <div><label htmlFor={`${kind}-file`} className={labelClass}>CSV file</label><input id={`${kind}-file`} name="file" type="file" accept=".csv,text/csv" required className={`mt-1 ${inputClass}`} /></div>
      {kind === "certificates" ? null : <div>
        <label htmlFor={`${kind}-market`} className={labelClass}>If a row doesn&apos;t say, {people ? "they want to" : "it's"}</label>
        <select id={`${kind}-market`} name="market" className={`mt-1 ${inputClass}`}><option value="LET">{people ? "Rent" : "To let"}</option><option value="SALE">{people ? "Buy" : "For sale"}</option></select>
      </div>}
      {people ? <label className="flex items-start gap-3 text-sm text-slate-700"><input type="checkbox" name="agreed" required className="mt-0.5" /> <span>These people have agreed to hear from us by text about properties.</span></label> : null}
      <div className="flex flex-wrap items-center gap-4">
        <button disabled={pending} className={buttonClass}>{pending ? "Importing…" : `Import ${what}`}</button>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download={`tenurage-${kind}.csv`} className="text-sm font-medium text-slate-500 underline hover:text-slate-900">Download a template</a>
      </div>
      {r && !r.ok ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{r.error}</p> : null}
      {r?.ok ? (
        <div role="status" className="space-y-2 text-sm">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">Added {r.added.toLocaleString("en-GB")}.{r.already ? ` ${r.already.toLocaleString("en-GB")} already here, left as they were.` : ""} <Link href={kind === "certificates" ? "/compliance" : `/${kind}`} className="font-medium underline">See {kind === "certificates" ? "what's due" : kind}</Link></p>
          {r.leftOut ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{r.leftOut.count.toLocaleString("en-GB")} {r.leftOut.count === 1 ? "was" : "were"} left out. {r.leftOut.why} Then import the same file again to add the rest.</p> : null}
          {r.problems.length ? (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              <p className="font-medium">{r.problems.length === 1 ? "1 row has" : `${r.problems.length.toLocaleString("en-GB")} rows have`} a problem. Fix them in the file and import it again.</p>
              <ul className="mt-1">{r.problems.slice(0, 20).map((p) => <li key={p.line}>Row {p.line}: {p.reason}</li>)}</ul>
              {r.problems.length > 20 ? <p>And {r.problems.length - 20} more.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
