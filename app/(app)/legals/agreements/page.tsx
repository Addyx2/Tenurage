import Link from "next/link";
import { FileSignature, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { buttonClass, EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, URGENCY } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { agreementItems, agreementLabel } from "@/lib/legals/owners";
import { ACTED_ON, agreementFacts, liveOn } from "@/lib/legals/owners-store";
import { tenancyItems } from "@/lib/legals/rules";
import { tenancyFacts } from "@/lib/legals/store";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";
import { signState } from "@/lib/walkthroughs/rules";

import { Pills, Rows } from "../parts";

export const metadata = { title: "Agreements" };
export const dynamic = "force-dynamic";

/** Tenancies, and what the agency has agreed with landlords and sellers. */
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const today = londonDay();
  const show = (await searchParams).show ?? "";
  const ended = show === "ended";
  const { agencyId } = user;
  const live = { OR: [{ endOn: null }, { endOn: { gte: toDate(today)! } }] };
  const past = { lt: toDate(today)! };
  const address = { property: { select: { address: true } } };
  const [tenancies, agreements, without, endedCount, endedAgreements, records] = await Promise.all([
    prisma.tenancy.findMany({ where: { agencyId, ...(ended ? { endOn: past } : live) }, include: address, orderBy: ended ? { endOn: "desc" } : { property: { address: "asc" } }, take: 500 }),
    prisma.agreement.findMany({ where: { agencyId, ...(ended ? { endedOn: past } : liveOn(today)) }, include: { ...address, landlord: { select: { name: true, kind: true } } }, orderBy: ended ? { endedOn: "desc" } : { property: { address: "asc" } }, take: 500 }),
    prisma.property.findMany({ where: { agencyId, ...ACTED_ON, agreements: { none: liveOn(today) } }, select: { id: true, address: true }, orderBy: { address: "asc" } }),
    prisma.tenancy.count({ where: { agencyId, endOn: past } }),
    prisma.agreement.count({ where: { agencyId, endedOn: past } }),
    // Kept with the tenancy they're for; without one, they're current.
    prisma.walkthrough.findMany({ where: { agencyId, signOffs: { some: ended ? { tenancy: { endOn: past } } : { OR: [{ tenancyId: null }, { tenancy: live }] } } }, include: { ...address, signOffs: { orderBy: { createdAt: "asc" }, select: { name: true, signedAt: true } } }, orderBy: { createdAt: "desc" }, take: 500 }),
  ]);
  const tenancyRows = tenancies.map((t) => {
    const f = tenancyFacts(t);
    const worst = tenancyItems(f, today).map((i) => ({ ...i.status, label: i.status.state === "missing" ? `${i.label}: no record` : `${i.label}: ${i.status.label}` })).filter((s) => s.state !== "ok" && s.state !== "none").sort((a, b) => URGENCY[a.state] - URGENCY[b.state])[0];
    return { id: t.id, href: `/legals/${t.id}`, title: street(t.property.address), detail: t.tenants, note: `${money(t.rent, "LET")} · ${f.endOn ? `${f.endOn < today ? "ended" : "ends"} ${dayLabel(f.endOn)}` : `${f.startOn > today ? "starts" : "since"} ${dayLabel(f.startOn)}`}`, status: worst };
  });
  const agreementRows = agreements.map((a) => {
    const f = agreementFacts(a);
    const worst = agreementItems(f, today).map((i) => i.status).filter((s) => s.state !== "ok").sort((x, y) => URGENCY[x.state] - URGENCY[y.state])[0];
    return { id: a.id, href: `/legals/agreements/${a.id}`, title: street(a.property.address), detail: a.landlord.name, note: `${agreementLabel(a.kind)}${ended ? ` · ended ${dayLabel(f.endedOn!)}` : ""}`, status: worst };
  });
  const recordRows = records.map((w) => ({ id: w.id, href: `/walkthroughs/${w.id}#sign`, title: street(w.property.address), detail: w.signOffs.map((s) => s.name).join(", "), note: `Photographed ${dayLabel(londonDay(w.createdAt))}`, status: signState(w.signOffs) }));
  const showRecords = show !== "landlords" && show !== "tenancies" && recordRows.length > 0;
  const showTenancies = show !== "records" && show !== "landlords" && tenancyRows.length > 0;
  const showAgreements = show !== "tenancies" && show !== "records" && agreementRows.length > 0;
  const addTenancy = <Link href="/legals/new" className={subtleButtonClass}>Add a tenancy</Link>;
  return (
    <>
      <PageTitle title="Agreements." description="Tenancies with your tenants, and your own terms with landlords and sellers." actions={<>{addTenancy}<Link href="/legals/agreements/new" className={buttonClass}><Plus className="h-4 w-4" /> Add an agreement</Link></>} />
      <div className="space-y-4">
        <Pills path="/legals/agreements" value={show} options={[{ value: "", label: "Current" }, { value: "tenancies", label: "Tenancies" }, { value: "records", label: "Move-in records" }, { value: "landlords", label: "With landlords" }, { value: "ended", label: `Ended ${endedCount + endedAgreements}` }]} />
        {showTenancies ? <Rows title={ended ? "Ended tenancies" : "Tenancies"} rows={tenancyRows} /> : null}
        {showRecords ? <Rows title="Move-in records" note="How each home was when the tenants moved in, for them to sign." rows={recordRows} /> : null}
        {showAgreements ? <Rows title={ended ? "Ended with landlords and sellers" : "With landlords and sellers"} rows={agreementRows} /> : null}
        {!showTenancies && !showAgreements && !showRecords ? <EmptyState icon={FileSignature} title={ended ? "None have ended" : "None yet"} description={ended ? undefined : "Add the tenancies you look after, and what you've agreed with each landlord: what you do, your fee, and how it ends."} /> : null}
        {!ended && show !== "tenancies" && show !== "records" && without.length ? <Rows title="No agreement recorded" note="Properties you act on without your terms recorded here." rows={without.map((p) => ({ id: p.id, href: `/legals/agreements/new?property=${p.id}`, title: street(p.address), note: "Add it" }))} /> : null}
      </div>
    </>
  );
}
