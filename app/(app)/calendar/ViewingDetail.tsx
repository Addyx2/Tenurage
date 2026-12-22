import type { Prisma } from "@prisma/client";
import Link from "next/link";

import { ContactButtons } from "@/components/people";
import { inputClass } from "@/components/ui";
import { slotLabel } from "@/lib/linkbot/campaign";
import { directionsUrl } from "@/lib/media";

import { cancelViewingAction, markViewingAction, moveViewingAction } from "./viewing-actions";

export type DayViewing = Prisma.ViewingGetPayload<{ include: { property: true; applicant: true } }>;

const pill = "rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50";

/** What the office can do with a viewing, on its day in the Calendar: `free` are the property's open slots, `back` this page. */
export function ViewingDetail({ v, free, back }: { v: DayViewing; free: { id: string; startAt: Date }[]; back: string }) {
  const now = new Date();
  const first = v.applicant?.firstName ?? "them";
  return (
    <div className="mt-1 text-sm">
      {v.applicant ? <Link href={`/applicants/${v.applicant.id}`} className="text-slate-500 underline hover:text-slate-900">{v.applicant.firstName} {v.applicant.lastName}</Link> : null}
      {v.bookedVia === "linkbot" ? <span className="text-ai-600"> · by Swarmp Push</span> : null}
      {v.status === "DONE" ? <span className="text-slate-500"> · Happened</span> : v.status === "NO_SHOW" ? <span className="text-slate-500"> · No-show</span> : null}
      {v.interest || v.feedback ? <p className="mt-1 text-slate-600">{v.interest ? `${v.interest}/5` : ""}{v.feedback ? <span className="font-serif text-base"> “{v.feedback}”</span> : null}</p> : null}
      {v.status !== "BOOKED" ? null : v.endAt < now ? (
        <form action={markViewingAction} className="mt-2 flex gap-1.5">
          <input type="hidden" name="viewingId" value={v.id} />
          <button name="status" value="DONE" className={pill}>Happened</button>
          <button name="status" value="NO_SHOW" className={pill}>No-show</button>
        </form>
      ) : (
        <>
          <ContactButtons compact className="mt-2" phone={v.applicant?.phone ?? null} name={first} directions={directionsUrl(v.property.address, v.property.postcode)} />
          <details className="mt-2">
            <summary className="w-fit cursor-pointer text-xs text-slate-500 hover:text-slate-900">Move or cancel</summary>
            <form action={cancelViewingAction} className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="viewingId" value={v.id} />
              <input type="hidden" name="back" value={back} />
              {free.length ? (
                <>
                  <select name="toViewingId" aria-label="Move to" className={`${inputClass} w-auto py-1.5`}>{free.map((f) => <option key={f.id} value={f.id}>{slotLabel(f.startAt)}</option>)}</select>
                  <button formAction={moveViewingAction} className={pill}>Move</button>
                </>
              ) : <p className="w-full text-xs text-slate-500">To move it, <Link href={`/properties/${v.propertyId}#viewings`} className="underline">open another slot</Link> first.</p>}
              <button className={`${pill} hover:text-red-700`}>Cancel viewing</button>
              <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" name="text" defaultChecked={!!v.applicant?.phone} /> Text {first}</label>
            </form>
          </details>
        </>
      )}
    </div>
  );
}
