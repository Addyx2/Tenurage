import Link from "next/link";
import { Plus, Scale } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { buttonClass, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { URGENCY } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { MATTER_KINDS, matterStatus } from "@/lib/legals/owners";
import { matterFacts } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

import { Rows } from "../parts";

export const metadata = { title: "Other legals" };
export const dynamic = "force-dynamic";

/** Legal records that aren't an ownership, agreement or notice. */
export default async function OtherLegalsPage() {
  const user = await requireUser();
  const today = londonDay();
  const all = await prisma.legalMatter.findMany({ where: { agencyId: user.agencyId }, include: { property: { select: { address: true } }, landlord: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 500 });
  const rows = all.map((m) => ({ id: m.id, open: !m.closedOn, href: `/legals/other/${m.id}`, title: m.title, detail: [MATTER_KINDS[m.kind as keyof typeof MATTER_KINDS], m.property && street(m.property.address), m.landlord?.name].filter(Boolean).join(" · "), note: m.closedOn ? undefined : m.nextWhat || undefined, status: matterStatus(matterFacts(m), today) }));
  const open = rows.filter((r) => r.open).sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || (a.status.date ?? "9999").localeCompare(b.status.date ?? "9999"));
  const closed = rows.filter((r) => !r.open);
  const add = <Link href="/legals/other/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a record</Link>;
  return (
    <>
      <PageTitle title="Other legals." subtitle={open.length ? `${open.length} open.` : undefined} description="Disputes, court cases, powers of attorney, insurance, and anything else with a date to keep." actions={add} />
      <div className="space-y-4">
        {open.length ? <Rows title="Open" rows={open} /> : null}
        {closed.length ? <Rows title="Closed" rows={closed} /> : null}
        {rows.length ? null : <EmptyState icon={Scale} title="Nothing here yet" description="Add a record, and its next date shows in Legals and the Calendar." action={add} />}
      </div>
    </>
  );
}
