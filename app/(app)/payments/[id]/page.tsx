import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { refreshPayments } from "@/lib/payments/bank";
import { mayHavePaid } from "@/lib/payments/messages";
import { collects, rentRow } from "@/lib/payments/store";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

import { addChargeAction, changeChargeAction, pauseAction, placePaymentAction, recordPaymentAction } from "../actions";
import { h2, panel, quiet, Said, Waiting } from "../parts";

export const metadata = { title: "Rent" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** One tenancy's rent: what was due, what came in, and what's been said about it. */
export default async function RentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  await refreshPayments(user.agencyId);
  const row = await rentRow(user.agencyId, id);
  if (!row) notFound();
  const { tenancy: t, ledger: l, status } = row;
  const today = londonDay();
  const waiting = t.messages.filter((m) => m.status === "READY");
  const sent = t.messages.filter((m) => m.status !== "READY");
  const held = l.owedPence > 0 && (await mayHavePaid(user.agencyId)).has(t.id);
  const hidden = <input type="hidden" name="tenancyId" value={t.id} />;
  return (
    <div className="pt-4 md:pt-8">
      <Link href="/payments" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Payments</Link>
      <header className="mb-6 md:mb-8">
        <h1 className="headline break-words text-3xl md:text-[44px]">{street(t.property.address)}</h1>
        <p className="mt-2 text-[15px] text-slate-500"><Link href={`/legals/${t.id}`} className="hover:underline">{t.tenants}</Link> · {poundsLabel(t.rent * 100)} a month, due on day {t.rentDay}</p>
        <div className="mt-3 flex flex-wrap gap-1.5"><Badge tone={STATE_TONE[status.state]} className="tabular">{status.label}</Badge>{row.paused ? <Badge tone="slate">Messages paused</Badge> : null}</div>
      </header>
      <Said {...(await searchParams)} />
      {!collects(t, today) ? <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">Your agreement with the landlord is to find a tenant only, so new rent isn&apos;t tracked here.</p> : null}
      {held ? <p className="mb-4 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-800">A payment waiting to be matched might be theirs, so no message goes until it&apos;s sorted. <Link href="/payments/match" className="font-medium underline">Check it</Link></p> : null}
      {l.owedPence >= t.rent * 300 ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">They owe at least three months&apos; rent. The landlord may be able to ask a court for the property back. Speak to a solicitor before giving notice.</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {waiting.length ? <section className={panel}><h2 className={h2}>Messages to check</h2><ul className="mt-2">{waiting.map((m) => <Waiting key={m.id} m={m} from="tenancy" />)}</ul></section> : null}
          <section className={panel}>
            <h2 className={h2}>Due</h2>
            {l.lines.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nothing has fallen due since you started tracking rent.</p> : (
              <ul className="mt-1">
                {[...l.lines].reverse().map((c) => (
                  <li key={c.key} className="border-t border-slate-200 py-3.5 first:border-t-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="tabular text-[15px]"><span className="font-medium">{poundsLabel(c.amountPence)}</span> <span className="text-slate-500">{c.label}, {dayLabel(c.dueOn)}</span></p>
                      <p className="tabular text-sm text-slate-500">{c.amountPence === 0 ? "Nothing due" : c.leftPence === 0 ? "Paid" : c.leftPence === c.amountPence ? "Not paid" : `${poundsLabel(c.leftPence)} left to pay`}</p>
                    </div>
                    <details className="mt-1 text-sm">
                      <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Change the amount</summary>
                      <form action={changeChargeAction} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="chargeId" value={c.id} /><input name="amount" required inputMode="decimal" defaultValue={(c.amountPence / 100).toFixed(2)} aria-label={`${c.label} due ${dayLabel(c.dueOn)}`} className={`${inputClass} w-32 py-2`} /><button className={`${subtleButtonClass} py-2`}>Save</button><span className="text-slate-500">For a part month or a discount. 0 if nothing was due.</span></form>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={panel}>
            <h2 className={h2}>Paid <span className="tabular text-[13px] font-normal text-slate-500">{poundsLabel(row.paidPence)}</span></h2>
            {t.payments.length === 0 ? <p className="mt-2 text-sm text-slate-500">No payments yet.</p> : (
              <ul className="mt-1">
                {t.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t border-slate-200 py-3.5 first:border-t-0">
                    <div className="min-w-0"><p className="tabular text-[15px]"><span className="font-medium">{poundsLabel(p.amountPence)}</span> <span className="text-slate-500">{dayLabel(day(p.receivedOn)!)}</span></p><p className="break-words text-sm text-slate-500">{[p.payer, p.reference].filter(Boolean).join(" · ")}</p><p className="text-sm text-slate-500">{p.accountId ? "Matched" : "Recorded"} by {p.matchedBy}</p></div>
                    <form action={placePaymentAction}>{hidden}<input type="hidden" name="from" value="tenancy" /><input type="hidden" name="paymentId" value={p.id} /><button name="to" value="undo" className={quiet}>{p.accountId ? "Not theirs" : "Remove"}</button></form>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {sent.length ? (
            <section className={panel}>
              <h2 className={h2}>What&apos;s been said</h2>
              <ul className="mt-1">
                {sent.map((m) => (
                  <li key={m.id} className="border-t border-slate-200 py-3.5 first:border-t-0">
                    <p className="whitespace-pre-line break-words text-[15px]">{m.body}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{m.audience === "TEAM" ? "In the Teamline inbox" : `${m.status === "SKIPPED" ? "Not sent" : "Sent"} to ${m.name}`}{m.sentBy ? `, by ${m.sentBy}` : ""}{m.sentAt ? `, ${when.format(m.sentAt)}` : ""}</p>
                    {m.error ? <p className="text-xs text-amber-800">{m.error}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="space-y-4 lg:space-y-6">
          {t.phone ? <section className={panel}><h2 className={h2}>Contact</h2><ContactButtons push={`phone:${t.phone}`} phone={t.phone} name={t.tenants} className="mt-3" /></section> : null}
          <section className={panel}>
            <h2 className={h2}>Record a payment</h2>
            <p className="text-sm text-slate-500">For cash, or money paid somewhere Tenurage can&apos;t see.</p>
            <form action={recordPaymentAction} className="mt-3 space-y-3">{hidden}
              <div><label htmlFor="pay-amount" className={labelClass}>Amount</label><input id="pay-amount" name="amount" required inputMode="decimal" className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="pay-on" className={labelClass}>Paid on</label><input id="pay-on" name="on" type="date" required max={today} defaultValue={today} className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="pay-note" className={labelClass}>Note</label><input id="pay-note" name="note" maxLength={300} placeholder="Cash at the office" className={`mt-1 ${inputClass}`} /></div>
              <button className={subtleButtonClass}>Record it</button>
            </form>
          </section>
          <section className={panel}>
            <h2 className={h2}>Late-rent messages</h2>
            {row.paused ? (
              <form action={pauseAction} className="mt-2 space-y-3 text-sm">{hidden}
                <p className="break-words">Paused by {t.pause!.byName}{t.pause!.until ? ` until the end of ${dayLabel(day(t.pause!.until)!)}` : ""}: {t.pause!.reason}</p>
                <button name="do" value="resume" className={subtleButtonClass}>Start them again</button>
              </form>
            ) : (
              <details className="mt-2 text-sm">
                <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Pause them</summary>
                <form action={pauseAction} className="mt-3 space-y-3">{hidden}
                  <p className="text-slate-500">You must stop asking for arrears if the tenant is in the government&apos;s Breathing Space scheme. Pause for a payment plan or a dispute too.</p>
                  <div><label htmlFor="reason" className={labelClass}>Why</label><input id="reason" name="reason" required maxLength={200} placeholder="Breathing Space" className={`mt-1 ${inputClass}`} /></div>
                  <div><label htmlFor="until" className={labelClass}>Last day (optional)</label><input id="until" name="until" type="date" min={today} className={`mt-1 ${inputClass}`} /></div>
                  <button className={subtleButtonClass}>Pause messages</button>
                </form>
              </details>
            )}
          </section>
          <details className="text-sm">
            <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Add something else they owe</summary>
            <form action={addChargeAction} className={`${panel} mt-3 space-y-3`}>{hidden}
              <div><label htmlFor="label" className={labelClass}>What for</label><input id="label" name="label" required maxLength={80} placeholder="Arrears from before" className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="owe-amount" className={labelClass}>Amount</label><input id="owe-amount" name="amount" required inputMode="decimal" className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="owe-on" className={labelClass}>Due on</label><input id="owe-on" name="on" type="date" required max={today} className={`mt-1 ${inputClass}`} /></div>
              <p className="text-slate-500">The law limits what a tenant can be charged for, so only add what they really owe.</p>
              <button className={subtleButtonClass}>Add it</button>
            </form>
          </details>
        </div>
      </div>
    </div>
  );
}
