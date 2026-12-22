import Link from "next/link";
import { notFound } from "next/navigation";

import { street } from "@/components/PropertyCard";
import { buttonClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { agreementLabel, isLeasehold, isLive, leaseYears, ownershipItems, percent } from "@/lib/legals/owners";
import { ownershipFacts } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

import { Back, Details, DocLink, h2, Messages, Needs, panel } from "../../parts";
import { OwnershipForm } from "./OwnershipForm";

export const metadata = { title: "Ownership" };
export const dynamic = "force-dynamic";

/** Who owns one property. `owner` is a landlord just added from here, to put in the form. */
export default async function OwnershipPage({ params, searchParams }: { params: Promise<{ propertyId: string }>; searchParams: Promise<{ saved?: string; error?: string; owner?: string }> }) {
  const user = await requireUser();
  const { propertyId } = await params;
  const { owner, ...messages } = await searchParams;
  const p = await prisma.property.findFirst({ where: { id: propertyId, agencyId: user.agencyId }, include: { ownership: { include: { owners: { include: { landlord: true }, orderBy: [{ shareBp: "desc" }, { landlordId: "asc" }] } } }, agreements: { orderBy: { startOn: "desc" } } } });
  if (!p) notFound();
  const o = p.ownership;
  const today = londonDay();
  const seller = p.market === "SALE" ? "seller" : "landlord";
  // Archived ones can't be picked, except where they're already the owner.
  const landlords = await prisma.landlord.findMany({ where: { agencyId: user.agencyId, OR: [{ archivedAt: null }, { id: { in: o?.owners.map((x) => x.landlordId) ?? [] } }] }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const owners = o?.owners.map((x) => ({ landlordId: x.landlordId, share: o.held === "COMMON" ? percent(x.shareBp).replace("%", "") : "" })) ?? [];
  const added = owner && landlords.some((l) => l.id === owner) && !owners.some((x) => x.landlordId === owner) ? { landlordId: owner, share: "" } : null;
  const agreement = p.agreements.find((a) => isLive({ endedOn: day(a.endedOn) }, today));
  const leaseEnds = o ? day(o.leaseEndsOn) : null;
  const initial = { tenure: o?.tenure ?? "", held: o?.held ?? "", titleNumber: o?.titleNumber ?? "", provedOn: day(o?.provedOn ?? null) ?? "", leaseEndsOn: leaseEnds ?? "", freeholder: o?.freeholder ?? "", lenderConsent: o?.lenderConsent ?? "", freeholderConsent: o?.freeholderConsent ?? "", link: o?.link ?? "", notes: o?.notes ?? "" };
  const form = <OwnershipForm propertyId={p.id} market={p.market} landlords={landlords} owners={[...owners, ...(added ? [added] : owners.length ? [] : [{ landlordId: "", share: "" }])]} initial={initial} today={today} />;
  return (
    <div className="pt-4 md:pt-8">
      <Back href="/legals/ownerships">Ownerships</Back>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{street(p.address)}</h1>
          <p className="mt-2 text-[15px] text-slate-500">{o ? `Owned by ${o.owners.map((x) => x.landlord.name).join(" and ")}` : "No owner recorded"}</p>
        </div>
        <Link href={`/properties/${p.id}`} className={subtleButtonClass}>Open the property</Link>
      </header>
      <Messages {...messages} />
      {added ? <p role="status" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{landlords.find((l) => l.id === added.landlordId)!.name} is added as a landlord. Check the owners below, and save.</p> : null}
      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {o ? <Needs title="Checks" items={ownershipItems(ownershipFacts(o, p.market))} /> : null}
          <section id="owners" className={panel}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className={h2}>{o ? "Ownership" : `Who's the ${seller}?`}</h2>
              <Link href={`/legals/landlords/new?property=${p.id}`} className={o || landlords.length ? subtleButtonClass : buttonClass}>Add a new {seller}</Link>
            </div>
            {landlords.length ? form : <p className="text-sm text-slate-500">Add them, and they&apos;re recorded as the owner of this property.</p>}
          </section>
        </div>
        <div className="space-y-4 lg:space-y-6">
          {o ? (
            <section className={panel}>
              <h2 className={h2}>Owners</h2>
              <ul className="mt-2">
                {o.owners.map((x) => <li key={x.landlordId} className="border-t border-slate-200 first:border-t-0"><Link href={`/legals/landlords/${x.landlordId}`} className="group flex items-center justify-between gap-3 py-2.5 text-sm"><span className="min-w-0 break-words font-medium group-hover:underline">{x.landlord.name}</span><span className="tabular text-slate-500">{percent(x.shareBp)}</span></Link></li>)}
              </ul>
              <Details rows={[["Lease", isLeasehold(o.tenure) && leaseEnds && `${leaseYears(leaseEnds, today)} years left`], ["Title documents", o.link && <DocLink href={o.link} />]]} />
            </section>
          ) : null}
          <section className={panel}>
            <h2 className={h2}>Agreement</h2>
            {agreement ? <p className="mt-2 text-sm"><Link href={`/legals/agreements/${agreement.id}`} className="font-medium underline">{agreementLabel(agreement.kind)}</Link></p> : <><p className="mt-2 text-sm text-slate-500">None recorded.</p><Link href={`/legals/agreements/new?property=${p.id}`} className={`${subtleButtonClass} mt-3`}>Add the agreement</Link></>}
          </section>
        </div>
      </div>
    </div>
  );
}
