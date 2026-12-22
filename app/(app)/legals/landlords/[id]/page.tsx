import Link from "next/link";
import { notFound } from "next/navigation";

import { ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { agreementItems, agreementLabel, isLive, landlordItems, matterStatus, percent } from "@/lib/legals/owners";
import { agreementFacts, collectsFor, landlordFacts, liveOn, matterFacts } from "@/lib/legals/owners-store";
import { money } from "@/lib/matching";
import { statusLabel } from "@/lib/status";
import { londonDay } from "@/lib/time";

import { archiveLandlordAction } from "../../owner-actions";
import { Back, Details, h2, Messages, Needs, panel, Rows } from "../../parts";

export const metadata = { title: "Landlord" };
export const dynamic = "force-dynamic";

/** One landlord: how to reach them, what they own, what's agreed, and what's still to check. */
export default async function LandlordPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const today = londonDay();
  const l = await prisma.landlord.findFirst({
    where: { id, agencyId: user.agencyId },
    include: {
      shares: { include: { ownership: { include: { property: { include: { agreements: { where: liveOn(today) } } } } } } },
      agreements: { include: { property: { select: { address: true } }, landlord: { select: { kind: true } } }, orderBy: { startOn: "desc" } },
      matters: { orderBy: [{ closedOn: "desc" }, { nextOn: "asc" }] },
    },
  });
  if (!l) notFound();
  const live = l.agreements.filter((a) => isLive(agreementFacts(a), today));
  const owned = l.shares.map((s) => ({ ...s.ownership.property, shareBp: s.shareBp })).sort((a, b) => a.address.localeCompare(b.address));
  return (
    <div className="pt-4 md:pt-8">
      <Back href="/legals/landlords">Landlords</Back>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{l.name}</h1>
          <p className="mt-2 text-[15px] text-slate-500">{l.kind === "COMPANY" ? "Company" : "Person"}{l.contact ? ` · ask for ${l.contact}` : ""}{l.archivedAt ? " · archived" : ""}</p>
        </div>
        <Link href={`/legals/landlords/${l.id}/edit`} className={subtleButtonClass}>Edit</Link>
      </header>
      <Messages {...await searchParams} />
      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {l.archivedAt ? null : <Needs title="Checks" items={landlordItems(landlordFacts(l), collectsFor({ ...l, agreements: live }))} />}
          {owned.length ? <Rows title="Properties" rows={owned.map((p) => ({ id: p.id, href: `/legals/ownerships/${p.id}`, title: street(p.address), detail: `${money(p.price, p.market)} · ${statusLabel(p.status)}`, note: p.shareBp < 10_000 ? `Owns ${percent(p.shareBp)}` : undefined }))} /> : <section className={panel}><h2 className={h2}>Properties</h2><p className="mt-2 text-sm text-slate-500">None yet. Choose a property in <Link href="/legals/ownerships" className="font-medium underline">Ownerships</Link>, and pick them as its owner.</p></section>}
          {l.agreements.length ? <Rows title="Agreements" rows={l.agreements.map((a) => ({ id: a.id, href: `/legals/agreements/${a.id}`, title: agreementLabel(a.kind), detail: street(a.property.address), status: agreementItems(agreementFacts(a), today).find((i) => i.status.state !== "ok")?.status ?? { state: isLive(agreementFacts(a), today) ? ("ok" as const) : ("none" as const), label: isLive(agreementFacts(a), today) ? "Current" : "Ended", date: null } }))} /> : null}
          {l.matters.length ? <Rows title="Other legal records" rows={l.matters.map((m) => ({ id: m.id, href: `/legals/other/${m.id}`, title: m.title, detail: m.nextWhat, status: matterStatus(matterFacts(m), today) }))} /> : null}
        </div>
        <div className="space-y-4 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>Details</h2>
            <Details rows={[["Company number", l.companyNumber], ["Phone", l.phone && displayPhone(l.phone)], ["Email", l.email && <a href={`mailto:${l.email}`} className="hover:underline">{l.email}</a>], ["Address for post", l.address], ["HMRC approval", l.taxApproval], ["Rent", owned.length > 0 && <Link href="/payments/landlords" className="font-medium underline">See in Payments</Link>], ["Notes", l.notes]]} />
            {!l.phone && !l.email && !l.address ? <p className="mt-2 text-sm text-slate-500">No way to reach them yet. Edit to add a phone number or email.</p> : null}
            {l.phone ? <ContactButtons push={`phone:${l.phone}`} phone={l.phone} name={l.contact || l.name} className="mt-4" /> : null}
          </section>
          <form action={archiveLandlordAction}>
            <input type="hidden" name="landlordId" value={l.id} />
            <button name="archive" value={l.archivedAt ? "0" : "1"} className="text-sm text-slate-500 hover:text-slate-900">{l.archivedAt ? "Bring them back" : "Archive, when you no longer act for them"}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
