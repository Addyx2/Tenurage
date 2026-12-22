import { notFound } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

import { AgreementForm } from "../../AgreementForm";

export const metadata = { title: "Edit an agreement" };

export default async function EditAgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const a = await prisma.agreement.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { id: true, address: true, market: true } } } });
  if (!a) notFound();
  const landlords = await prisma.landlord.findMany({ where: { agencyId: user.agencyId, OR: [{ archivedAt: null }, { id: a.landlordId }] }, select: { id: true, name: true, kind: true }, orderBy: { name: "asc" } });
  const amount = (n: number | null) => (n === null ? "" : String(n / 100));
  const initial = { propertyId: a.propertyId, landlordId: a.landlordId, kind: a.kind, startOn: day(a.startOn)!, signedOn: day(a.signedOn) ?? "", signedAway: a.signedAway ? "on" : "", fixedUntil: day(a.fixedUntil) ?? "", noticeDays: a.noticeDays === null ? "" : String(a.noticeDays), fee: amount(a.feeBp), feeFixed: amount(a.feePence), repairLimit: amount(a.repairLimitPence), link: a.link ?? "", notes: a.notes };
  return (
    <>
      <PageTitle title={street(a.property.address)} subtitle="Edit the agreement" />
      <Card className="max-w-2xl p-6"><AgreementForm agreementId={a.id} properties={[{ ...a.property, ownerId: null }]} landlords={landlords} initial={initial} today={londonDay()} /></Card>
    </>
  );
}
