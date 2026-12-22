import Link from "next/link";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ACTED_ON } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

import { AgreementForm } from "../AgreementForm";

export const metadata = { title: "Add an agreement" };
export const dynamic = "force-dynamic";

export default async function NewAgreementPage({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  const user = await requireUser();
  const { property } = await searchParams;
  const [rows, landlords] = await Promise.all([
    prisma.property.findMany({ where: { agencyId: user.agencyId, ...ACTED_ON }, select: { id: true, address: true, market: true, ownership: { select: { owners: { select: { landlordId: true }, orderBy: [{ shareBp: "desc" }, { landlordId: "asc" }], take: 1 } } } }, orderBy: { address: "asc" } }),
    prisma.landlord.findMany({ where: { agencyId: user.agencyId, archivedAt: null }, select: { id: true, name: true, kind: true }, orderBy: { name: "asc" } }),
  ]);
  const properties = rows.map(({ ownership, ...p }) => ({ ...p, ownerId: ownership?.owners[0]?.landlordId ?? null }));
  const chosen = properties.find((p) => p.id === property);
  return (
    <>
      <PageTitle title="Add an agreement" description="What you've agreed to do for a landlord or seller, and what they pay you." />
      {landlords.length ? <Card className="max-w-2xl p-6"><AgreementForm properties={properties} landlords={landlords} initial={{ propertyId: chosen?.id ?? "", landlordId: chosen?.ownerId ?? "", startOn: londonDay() }} today={londonDay()} /></Card> : <EmptyState title="Add the landlord first" description="An agreement is with someone, so record who they are, then come back." action={<Link href={`/legals/landlords/new${chosen ? `?property=${chosen.id}` : ""}`} className={buttonClass}>Add a landlord</Link>} />}
    </>
  );
}
