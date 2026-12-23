import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { doneWord, isOpen, nextOn, stageInfo, stepsFor } from "@/lib/disposition/rules";
import { dealRecord, linkedTo } from "@/lib/disposition/records-store";
import { dealFacts } from "@/lib/disposition/store";
import { displayPhone } from "@/lib/integrations/phone";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

import { moveDealAction, stepAction, toldAction } from "../actions";
import { Dates, LinkedPanel, RECORDS } from "../records";

export const metadata = { title: "Offer" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";

export default async function DealPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const d = await prisma.deal.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: true, tenancy: { select: { id: true } } } });
  if (!d) notFound();
  const others = await prisma.deal.findMany({ where: { agencyId: user.agencyId, propertyId: d.propertyId, id: { not: d.id }, stage: { in: ["OFFERED", "ACCEPTED"] } }, orderBy: { amount: "desc" } });
  const sale = d.market === "SALE";
  const owner = sale ? "seller" : "landlord";
  const today = londonDay();
  const facts = dealFacts(d);
  const next = nextOn(facts, today);
  const steps = stepsFor(d.market);
  const left = steps.filter((s) => !facts.steps[s.key]).length;
  const info = stageInfo(d.stage);
  const made = d.stage === "COMPLETED";
  const record = await dealRecord(user.agencyId, d.id);
  const linked = record && (await linkedTo(user.agencyId, [record])).get(record.id);
  const rival = others.find((o) => o.stage === "ACCEPTED");

  return (
    <div className="pt-4 md:pt-8">
      <Link href={made ? RECORDS[sale ? "SALE" : "LET"].path : `/disposition?market=${d.market}`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {made ? RECORDS[sale ? "SALE" : "LET"].title : "Offers"}</Link>
      <header className="mb-6 md:mb-8">
        <h1 className="headline break-words text-3xl md:text-[44px]">{money(d.amount, d.market)} <span className="text-slate-400">{made ? "to" : "from"} {d.name}</span></h1>
        <p className="mt-2 text-[15px] text-slate-500"><Link href={`/properties/${d.propertyId}`} className="hover:text-slate-900 hover:underline">{d.property.address}</Link> · {sale ? "asking" : "advertised at"} {money(d.property.price, d.market)}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge tone={info.tone}>{d.stage === "COMPLETED" ? doneWord(d.market) : d.stage === "ACCEPTED" ? `${sale ? "Sale" : "Let"} agreed` : info.label}{d.closedOn ? ` ${dayLabel(day(d.closedOn)!)}` : ""}</Badge>
          {next ? <Badge tone={STATE_TONE[next.state]} className="tabular">{next.label}</Badge> : null}
        </div>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {d.stage === "COMPLETED" && !sale ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{d.tenancy ? "The tenancy is in Legals." : "Add the tenancy, so its deposit and paperwork deadlines are tracked."}</span>
          <Link href={d.tenancy ? `/legals/${d.tenancy.id}` : `/legals/new?deal=${d.id}`} className={d.tenancy ? subtleButtonClass : buttonClass}>{d.tenancy ? "Open the tenancy" : "Add the tenancy"}</Link>
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {made && record ? <section className={panel}><h2 className={h2}>Dates</h2><Dates dates={record.dates} /></section> : null}
          {record && linked ? <LinkedPanel record={record} linked={linked} /> : null}
          {isOpen(d.stage) && !facts.toldOn ? (
            <section className={panel}>
              <h2 className={h2}>Tell the {owner}</h2>
              <p className="mt-1 text-sm text-slate-500">{sale ? "Put every offer to them in writing. The Property Ombudsman's code gives you two working days, to confirm it to them and the buyer." : "Put it to them in writing, with what comes with it."}</p>
              <form action={toldAction} className="mt-4 flex flex-wrap items-center gap-2">
                <input type="hidden" name="dealId" value={d.id} />
                <input name="toldOn" type="date" required max={today} defaultValue={today} aria-label="The day you told them" className={cn(inputClass, "w-auto")} />
                <button className={buttonClass}>Told them on this day</button>
              </form>
            </section>
          ) : null}
          {d.stage === "OFFERED" ? (
            <section className={panel}>
              <h2 className={h2}>What did they say?</h2>
              <p className="mt-1 text-sm text-slate-500">{rival ? `${rival.name}'s offer is already agreed. This one stays in case that falls through.` : `Accepting marks the property ${sale ? "under offer" : "let agreed"} and stops viewing invitations.${sale ? " Check the buyer's identity by the time you accept." : ""}`}</p>
              <form action={moveDealAction} className="mt-4 space-y-3">
                <input type="hidden" name="dealId" value={d.id} />
                {!rival ? <button name="to" value="ACCEPT" className={buttonClass}>The {owner} accepts</button> : null}
                <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                  <input name="note" maxLength={500} aria-label="Why it isn't going ahead" placeholder="Why not (optional)" className={cn(inputClass, "sm:w-64")} />
                  <button name="to" value="DECLINED" className={subtleButtonClass}>Declined</button>
                  <button name="to" value="WITHDRAWN" className={subtleButtonClass}>They withdrew it</button>
                </div>
              </form>
            </section>
          ) : null}
          {d.stage === "ACCEPTED" || Object.keys(facts.steps).length ? (
            <section className={panel}>
              <h2 className={h2}>Steps <span className="tabular text-[13px] font-normal text-slate-500">{steps.length - left} of {steps.length}</span></h2>
              <ul className="mt-2">
                {steps.map((s) => {
                  const on = facts.steps[s.key];
                  const row = (
                    <>
                      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border", on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 group-hover:border-slate-900")}>{on ? <Check className="h-3 w-3" strokeWidth={3} /> : null}</span>
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{s.label}</span>{s.help && !on ? <span className="block text-sm text-slate-500">{s.help}</span> : null}</span>
                      {on ? <span className="tabular shrink-0 text-sm text-slate-500">{dayLabel(on)}</span> : null}
                    </>
                  );
                  return (
                    <li key={s.key} className="border-t border-slate-200 first:border-t-0">
                      {d.stage === "ACCEPTED" ? (
                        <form action={stepAction}>
                          <input type="hidden" name="dealId" value={d.id} />
                          <input type="hidden" name="step" value={s.key} />
                          <button name="done" value={on ? "0" : "1"} aria-pressed={!!on} className="group flex w-full items-start gap-3 py-3 text-left">{row}</button>
                        </form>
                      ) : <div className="flex items-start gap-3 py-3">{row}</div>}
                    </li>
                  );
                })}
              </ul>
              {d.stage === "ACCEPTED" ? (
                <form action={moveDealAction} className="mt-4 space-y-4 border-t border-slate-200 pt-5">
                  <input type="hidden" name="dealId" value={d.id} />
                  <div className="flex flex-wrap items-center gap-3">
                    <input name="on" type="date" required min={facts.offeredOn} max={today} defaultValue={today} aria-label={sale ? "The day it completed" : "The day they moved in"} className={cn(inputClass, "w-auto")} />
                    <button name="to" value="COMPLETE" className={left ? subtleButtonClass : buttonClass}>{sale ? "Completed: it's sold" : "Moved in: it's let"}</button>
                    {left ? <span className="text-sm text-slate-500">{left} step{left === 1 ? "" : "s"} still open.</span> : null}
                  </div>
                  <details className="text-sm">
                    <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">It fell through</summary>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input name="note" maxLength={500} aria-label="What happened" placeholder="What happened (optional)" className={cn(inputClass, "sm:w-64")} />
                      <button name="to" value="WITHDRAWN" formNoValidate className={`${subtleButtonClass} hover:border-red-300 hover:text-red-700`}>Fell through: back on the market</button>
                    </div>
                  </details>
                </form>
              ) : null}
            </section>
          ) : null}
        </div>

        <div className="space-y-4 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>The offer</h2>
            {d.conditions ? <p className="mt-3 whitespace-pre-line break-words text-[15px]">{d.conditions}</p> : null}
            <dl className="mt-3 space-y-3 text-sm">
              <div><dt className="text-slate-500">Came in</dt><dd className="tabular">{dayLabel(facts.offeredOn)}</dd></div>
              {facts.toldOn ? <div><dt className="text-slate-500">{sale ? "Seller" : "Landlord"} told</dt><dd className="tabular">{dayLabel(facts.toldOn)}</dd></div> : null}
              {d.acceptedOn ? <div><dt className="text-slate-500">Accepted</dt><dd className="tabular">{dayLabel(day(d.acceptedOn)!)}</dd></div> : null}
              {d.closedNote ? <div><dt className="text-slate-500">Why it closed</dt><dd className="break-words">{d.closedNote}</dd></div> : null}
              {d.applicantId ? <div><dt className="text-slate-500">Applicant</dt><dd><Link href={`/applicants/${d.applicantId}`} className="font-medium hover:underline">{d.name}</Link></dd></div> : null}
              {d.phone ? <div><dt className="text-slate-500">Phone</dt><dd>{displayPhone(d.phone)}</dd></div> : null}
              {d.email ? <div><dt className="text-slate-500">Email</dt><dd className="break-words"><a href={`mailto:${d.email}`} className="hover:underline">{d.email}</a></dd></div> : null}
              {d.enquiryId ? <div><dt className="text-slate-500">Came from</dt><dd><Link href={`/reception/${d.enquiryId}`} className="font-medium underline">Reception</Link></dd></div> : null}
            </dl>
            {d.phone ? <ContactButtons push={d.applicantId ? `applicant:${d.applicantId}` : `phone:${d.phone}`} phone={d.phone} name={d.name} className="mt-4" /> : null}
          </section>
          {others.length ? (
            <section className={panel}>
              <h2 className={h2}>Other offers on {street(d.property.address)}</h2>
              <ul className="mt-2">{others.map((o) => <li key={o.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/disposition/${o.id}`} className="group flex items-baseline justify-between gap-3 py-2.5 text-sm"><span className="font-medium group-hover:underline">{o.name}</span><span className="tabular text-slate-500">{money(o.amount, o.market)}{o.stage === "ACCEPTED" ? " · agreed" : ""}</span></Link></li>)}</ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
