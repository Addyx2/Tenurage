import Link from "next/link";

import { buttonClass, inputClass } from "@/components/ui";
import { displayPhone } from "@/lib/integrations/phone";

import { sendMessageAction } from "./actions";

export const panel = "rounded-card border border-line bg-white p-5 md:p-7";
export const h2 = "text-lg font-semibold tracking-[-0.01em]";
export const quiet = "px-2 py-2 text-sm text-slate-500 hover:text-slate-900";

export function Said({ ok, error }: { ok?: string; error?: string }) {
  return (
    <>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {ok ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{ok}</p> : null}
    </>
  );
}

/** A late-rent message Swarmp has written, for someone to check, change and send. */
export function Waiting({ m, about, from }: { m: { id: string; tenancyId: string; audience: string; name: string; phone: string | null; body: string; error: string | null }; about?: string; from?: "tenancy" }) {
  return (
    <li className="border-t border-slate-200 py-4 first:border-t-0">
      <p className="text-[15px] font-medium">{m.name} <span className="font-normal text-slate-500">{m.audience === "LANDLORD" ? "Landlord" : "Tenant"}{m.phone ? ` · ${displayPhone(m.phone)}` : ""}</span></p>
      {about ? <p className="text-sm text-slate-500"><Link href={`/payments/${m.tenancyId}`} className="hover:underline">{about}</Link></p> : null}
      <form action={sendMessageAction} className="mt-2">
        <input type="hidden" name="messageId" value={m.id} />
        <input type="hidden" name="tenancyId" value={m.tenancyId} />
        {from ? <input type="hidden" name="from" value={from} /> : null}
        <textarea key={m.body} name="body" defaultValue={m.body} rows={4} maxLength={500} aria-label={`Message to ${m.name}`} className={inputClass} />
        {m.error ? <p className="mt-1 text-sm text-red-700">It didn&apos;t go last time: {m.error}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {m.phone ? <button name="do" value="send" className={buttonClass}>Send text</button> : <p className="text-sm text-amber-800">No mobile number. {m.audience === "LANDLORD" ? "Add it to the landlord" : <Link href={`/legals/${m.tenancyId}/edit`} className="font-medium underline">Add it to the tenancy</Link>} to text them.</p>}
          <button name="do" value="skip" className={quiet}>Don&apos;t send</button>
        </div>
      </form>
    </li>
  );
}
