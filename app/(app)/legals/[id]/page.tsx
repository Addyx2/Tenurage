import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { groundOf, NOTICE_KINDS, noticeStatus, tenancyItems, type NoticeKind } from "@/lib/legals/rules";
import { noticeFacts, tenancyFacts } from "@/lib/legals/store";
import { money } from "@/lib/matching";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { recordsOf } from "@/lib/walkthroughs/record";
import { kindLabel, signState } from "@/lib/walkthroughs/rules";

import { closeNoticeAction, endTenancyAction, recordDateAction } from "../actions";

export const metadata = { title: "Tenancy" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const CONFIRM: Record<NoticeKind, string> = { RENT: "The new rent has started", POSSESSION: "The tenant has left", TENANT: "The tenant has left" };

export default async function TenancyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { saved, error } = await searchParams;
  const t = await prisma.tenancy.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: true, notices: { orderBy: { servedOn: "desc" } } } });
  if (!t) notFound();
  const today = londonDay();
  const f = tenancyFacts(t);
  const records = await recordsOf(t);
  const items = tenancyItems(f, today);
  const ended = !!f.endOn && f.endOn <= today;
  const detail = (label: string, value: React.ReactNode) => (value ? <div><dt className="text-slate-500">{label}</dt><dd className="break-words">{value}</dd></div> : null);

  return (
    <div className="pt-4 md:pt-8">
      <Link href="/legals/agreements" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Agreements</Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{street(t.property.address)}</h1>
          <p className="mt-2 text-[15px] text-slate-500">{t.tenants} · {money(t.rent, "LET")} · {ended ? `ended ${dayLabel(f.endOn!)}` : `${f.startOn > today ? "starts" : "since"} ${dayLabel(f.startOn)}`}</p>
        </div>
        <Link href={`/legals/${t.id}/edit`} className={subtleButtonClass}>Edit</Link>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {saved ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved.</p> : null}
      {ended && t.property.status === "LET" ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">The property still says it&apos;s let. <Link href={`/properties/${t.propertyId}`} className="font-medium underline">Change its status</Link> when it&apos;s ready to let again.</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {items.length ? (
            <section className={panel}>
              <h2 className={h2}>Paperwork</h2>
              <ul className="mt-1">
                {items.map((i) => (
                  <li key={i.key} className="border-t border-slate-200 py-4 first:border-t-0">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0 max-w-md"><p className="text-[15px] font-medium">{i.label}</p><p className="text-sm text-slate-500">{i.help}</p></div>
                      <Badge tone={STATE_TONE[i.status.state]} className="tabular">{i.status.label}</Badge>
                    </div>
                    {i.key === "limit" || (i.key === "rightToRent" && f.rightToRentUntil) || (i.key !== "rightToRent" && i.key !== "terms" && (!t.depositPence || !f.depositOn)) ? (
                      i.status.state === "ok" || i.status.state === "none" ? null : <p className="mt-2 text-sm"><Link href={`/legals/${t.id}/edit`} className="font-medium underline">{i.key === "rightToRent" ? "Record the new check" : i.key === "limit" ? "Change the deposit" : "Add the deposit"}</Link></p>
                    ) : i.status.state !== "ok" && i.status.state !== "none" ? (
                      <form action={recordDateAction} className="mt-3 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="tenancyId" value={t.id} />
                        <input type="hidden" name="item" value={i.key} />
                        <input name="on" type="date" required max={today} defaultValue={today} aria-label={`${i.label}: the day it was done`} className={cn(inputClass, "w-auto py-2")} />
                        <button className={`${subtleButtonClass} py-2`}>Done on this day</button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {records.length ? (
            <section id="move-in" className={panel}>
              <h2 className={h2}>Move-in and move-out records</h2>
              <ul className="mt-1">
                {records.map((w) => {
                  const state = signState(w.signOffs);
                  return (
                    <li key={w.id} className="border-t border-slate-200 py-4 first:border-t-0">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0"><Link href={`/walkthroughs/${w.id}`} className="text-[15px] font-medium hover:underline">{kindLabel(w.kind)}</Link><p className="tabular text-sm text-slate-500">Photographed {dayLabel(londonDay(w.createdAt))}{w.status === "LOCKED" ? "" : ", not locked"}</p></div>
                        {state ? <Badge tone={STATE_TONE[state.state]}>{state.label}</Badge> : w.kind === "move_in" ? <Link href={`/walkthroughs/${w.id}#sign`} className="text-sm font-medium underline">Ask them to sign</Link> : null}
                      </div>
                      {w.signOffs.length ? <ul className="mt-2 text-sm">{w.signOffs.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-x-4"><span className="break-words">{s.name}</span><span className="tabular text-slate-500">{s.signedAt ? `Signed ${dayLabel(londonDay(s.signedAt))}${(s.notes as unknown[]).length ? ", with comments" : ""}` : "Not signed"}</span></li>)}</ul> : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <section id="notices" className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className={h2}>Notices</h2>
              {!ended ? <Link href={`/legals/${t.id}/notice`} className={`${subtleButtonClass} py-2`}>Record a notice</Link> : null}
            </div>
            {t.notices.length === 0 ? <p className="mt-2 text-sm text-slate-500">None. Rent increases, notices to leave and the tenant&apos;s own notice go here.</p> : (
              <ul className="mt-2">
                {t.notices.map((n) => {
                  const nf = noticeFacts(n);
                  const status = noticeStatus(nf, today);
                  const kind = n.kind as NoticeKind;
                  return (
                    <li key={n.id} className="border-t border-slate-200 py-4 first:border-t-0">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0">
                          <p className="text-[15px] font-medium">{NOTICE_KINDS[kind].label}{n.newRent ? ` to ${money(n.newRent, "LET")}` : ""}</p>
                          <p className="tabular text-sm text-slate-500">Given {dayLabel(nf.servedOn)} · {NOTICE_KINDS[kind].effective.toLowerCase()} {dayLabel(nf.effectiveOn)}</p>
                          {n.grounds.length ? <ul className="mt-1 text-sm">{n.grounds.map((g) => <li key={g}>Ground {g}: {groundOf(g)?.label.replace(/^./, (c) => c.toLowerCase())}</li>)}</ul> : null}
                          {n.notes ? <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-600">{n.notes}</p> : null}
                          {n.link ? <a href={n.link} target="_blank" rel="noreferrer" className="text-sm font-medium underline">Open the notice</a> : null}
                        </div>
                        <Badge tone={STATE_TONE[status.state]} className="tabular">{status.label}</Badge>
                      </div>
                      {n.status === "OPEN" ? (
                        <form action={closeNoticeAction} className="mt-3 flex flex-wrap gap-2">
                          <input type="hidden" name="noticeId" value={n.id} />
                          {nf.effectiveOn <= today ? <button name="to" value="DONE" className={`${subtleButtonClass} py-2`}>{CONFIRM[kind]}</button> : null}
                          <button name="to" value="WITHDRAWN" className="px-2 py-2 text-sm text-slate-500 hover:text-red-700">Withdraw it</button>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-4 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>Details</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {detail("Property", <Link href={`/properties/${t.propertyId}`} className="font-medium hover:underline">{t.property.address}</Link>)}
              {detail("Rent", `${money(t.rent, "LET")}, due on day ${t.rentDay}`)}
              {detail("Rent paid", <Link href={`/payments/${t.id}`} className="font-medium underline">See in Payments</Link>)}
              {detail("Rent last went up", f.rentChangedOn && dayLabel(f.rentChangedOn))}
              {detail("Deposit", t.depositPence !== null && (t.depositPence ? poundsLabel(t.depositPence) : "None"))}
              {detail("Deposit scheme", t.depositScheme)}
              {detail("Phone", t.phone && displayPhone(t.phone))}
              {detail("Email", t.email && <a href={`mailto:${t.email}`} className="hover:underline">{t.email}</a>)}
              {detail("Agreement", t.link && <a href={t.link} target="_blank" rel="noreferrer" className="font-medium underline">Open the document</a>)}
              {detail("Notes", t.notes && <span className="whitespace-pre-line">{t.notes}</span>)}
              {detail("Came from", t.dealId && <Link href={`/disposition/${t.dealId}`} className="font-medium underline">The offer</Link>)}
            </dl>
            {t.phone ? <ContactButtons push={`phone:${t.phone}`} phone={t.phone} name={t.tenants} className="mt-4" /> : null}
          </section>
          {!f.endOn ? (
            <details className="text-sm">
              <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">The tenancy has ended</summary>
              <form action={endTenancyAction} className={`${panel} mt-3 space-y-3`}>
                <input type="hidden" name="tenancyId" value={t.id} />
                <label htmlFor="endOn" className="block font-medium">Last day</label>
                <input id="endOn" name="endOn" type="date" required max={today} defaultValue={today} className={inputClass} />
                <button className={subtleButtonClass}>End the tenancy</button>
              </form>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  );
}
