import Link from "next/link";
import { Plus, UserRound } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { URGENCY } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { landlordItems } from "@/lib/legals/owners";
import { collectsFor, landlordFacts, liveOn } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

import { Rows } from "../parts";

export const metadata = { title: "Landlords" };
export const dynamic = "force-dynamic";

const SHOWN = 300;

/** Who owns the properties: landlords, and the sellers of ones for sale. */
export default async function LandlordsPage({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const archived = sp.show === "archived";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const [all, archivedCount] = await Promise.all([
    prisma.landlord.findMany({ where: { agencyId: user.agencyId, archivedAt: archived ? { not: null } : null }, include: { shares: { select: { ownership: { select: { property: { select: { address: true, agreements: { where: liveOn(londonDay()), select: { kind: true } } } } } } } }, agreements: { where: liveOn(londonDay()), select: { kind: true } } }, orderBy: { name: "asc" } }),
    prisma.landlord.count({ where: { agencyId: user.agencyId, archivedAt: { not: null } } }),
  ]);
  const words = q.toLowerCase();
  const list = all.filter((l) => !words || [l.name, l.contact, l.email ?? "", l.phone ? displayPhone(l.phone) : "", ...l.shares.map((s) => s.ownership.property.address)].some((x) => x.toLowerCase().includes(words)));
  const rows = list.slice(0, SHOWN).map((l) => {
    const worst = landlordItems(landlordFacts(l), collectsFor(l)).filter((i) => i.status.state !== "ok" && i.status.state !== "none").sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state])[0];
    const owns = l.shares.map((s) => street(s.ownership.property.address));
    return { id: l.id, href: `/legals/landlords/${l.id}`, title: l.name, detail: owns.length > 3 ? `${owns.slice(0, 2).join(", ")} and ${owns.length - 2} more` : owns.join(", ") || "No properties yet", status: worst && !archived ? { ...worst.status, label: worst.key === "identity" ? "Identity to check" : worst.status.label } : null };
  });
  return (
    <>
      <PageTitle
        title="Landlords."
        subtitle={archived ? "The ones you've archived." : all.length ? `${all.length} you act for.` : undefined}
        description="Everyone who owns a property on your books, including sellers."
        actions={
          <>
            {archived ? <Link href="/legals/landlords" className={subtleButtonClass}>Back to landlords</Link> : archivedCount ? <Link href="/legals/landlords?show=archived" className={subtleButtonClass}>Archived ({archivedCount})</Link> : null}
            <Link href="/legals/landlords/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a landlord</Link>
          </>
        }
      />
      {all.length ? (
        <>
          <form action="/legals/landlords" role="search" className="mb-4 sm:max-w-xs">
            {archived ? <input type="hidden" name="show" value="archived" /> : null}
            <input type="search" name="q" defaultValue={q} aria-label="Search landlords" placeholder="Name, contact or property" className={inputClass} />
          </form>
          {rows.length ? <Rows title={q ? "Matches" : "Everyone"} count={list.length} rows={rows} note={list.length > SHOWN ? `Showing the first ${SHOWN}. Search to find the rest.` : undefined} /> : <EmptyState icon={UserRound} title="Nobody matches" action={<Link href="/legals/landlords" className={subtleButtonClass}>Show all</Link>} />}
        </>
      ) : <EmptyState icon={UserRound} title={archived ? "Nobody here" : "No landlords yet"} description={archived ? undefined : "Add the people and companies you act for. Then record which properties they own, and what you've agreed with them."} action={archived ? undefined : <Link href="/legals/landlords/new" className={buttonClass}>Add a landlord</Link>} />}
    </>
  );
}
