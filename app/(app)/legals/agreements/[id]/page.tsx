import Link from "next/link";
import { notFound } from "next/navigation";

import { street } from "@/components/PropertyCard";
import { inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { AGREEMENT_KINDS, agreementItems, agreementLabel, isLive, percent } from "@/lib/legals/owners";
import { agreementFacts } from "@/lib/legals/owners-store";
import { poundsLabel } from "@/lib/pounds";
import { addDays, londonDay } from "@/lib/time";

import { endAgreementAction } from "../../owner-actions";
import { Back, Details, DocLink, h2, Messages, Needs, panel } from "../../parts";

export const metadata = { title: "Agreement" };
export const dynamic = "force-dynamic";

/** One agreement with a landlord or seller. */
export default async function AgreementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const a = await prisma.agreement.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: true, landlord: true } });
  if (!a) notFound();
  const today = londonDay();
  const f = agreementFacts(a);
  const live = isLive(f, today);
  const sale = AGREEMENT_KINDS[a.kind]?.market === "SALE";
  const fee = [a.feeBp !== null && `${percent(a.feeBp)} of the ${sale ? "price" : "rent"}`, a.feePence !== null && poundsLabel(a.feePence)].filter(Boolean).join(" and ");
  // The soonest it could end if notice were given today, as a starting point.
  const soonest = addDays(today, a.noticeDays ?? 0);
  return (
    <div className="pt-4 md:pt-8">
      <Back href="/legals/agreements">Agreements</Back>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{street(a.property.address)}</h1>
          <p className="mt-2 text-[15px] text-slate-500">{agreementLabel(a.kind)} for {a.landlord.name} · {f.endedOn ? `${live ? "ends" : "ended"} ${dayLabel(f.endedOn)}` : `${f.startOn > today ? "starts" : "since"} ${dayLabel(f.startOn)}`}</p>
        </div>
        <Link href={`/legals/agreements/${a.id}/edit`} className={subtleButtonClass}>Edit</Link>
      </header>
      <Messages {...await searchParams} />
      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {live ? <Needs title="Checks" items={agreementItems(f, today)}>{f.signedOn ? null : <p className="mt-2 text-sm"><Link href={`/legals/agreements/${a.id}/edit`} className="font-medium underline">Add the day it was signed</Link></p>}</Needs> : null}
          <section className={panel}>
            <h2 className={h2}>{f.endedOn ? "Ending" : "End it"}</h2>
            {f.endedOn ? (
              <form action={endAgreementAction} className="mt-2">
                <input type="hidden" name="agreementId" value={a.id} />
                <input type="hidden" name="carryOn" value="1" />
                <p className="text-sm text-slate-500">{live ? "Its last day is" : "It ended on"} {dayLabel(f.endedOn)}.</p>
                <button className={`${subtleButtonClass} mt-3`}>It carries on after all</button>
              </form>
            ) : (
              <form action={endAgreementAction} className="mt-2">
                <input type="hidden" name="agreementId" value={a.id} />
                <p className="text-sm text-slate-500">{a.noticeDays ? `The notice is ${a.noticeDays} days, so ${dayLabel(soonest)} if it's given today.` : "When one of you has given notice, or it's finished."}{f.fixedUntil && f.fixedUntil > today ? ` The fixed period runs to ${dayLabel(f.fixedUntil)}.` : ""}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label htmlFor="endedOn" className="text-sm font-medium">Last day</label>
                  <input id="endedOn" name="endedOn" type="date" required min={f.startOn} defaultValue={soonest > f.startOn ? soonest : f.startOn} className={`${inputClass} max-w-44 py-2`} />
                  <button className={`${subtleButtonClass} py-2`}>End the agreement</button>
                </div>
              </form>
            )}
          </section>
        </div>
        <section className={panel}>
          <h2 className={h2}>Details</h2>
          <Details rows={[
            ["Property", <Link key="p" href={`/properties/${a.propertyId}`} className="font-medium hover:underline">{a.property.address}</Link>],
            [sale ? "Seller" : "Landlord", <Link key="l" href={`/legals/landlords/${a.landlordId}`} className="font-medium hover:underline">{a.landlord.name}</Link>],
            ["Fee, including VAT", fee],
            ["Repairs you can approve", a.repairLimitPence !== null && `Up to ${poundsLabel(a.repairLimitPence)}`],
            ["Fixed until", f.fixedUntil && dayLabel(f.fixedUntil)],
            ["Notice", a.noticeDays !== null && `${a.noticeDays} days`],
            ["Document", a.link && <DocLink key="d" href={a.link} />],
            ["Notes", a.notes],
          ]} />
        </section>
      </div>
    </div>
  );
}
