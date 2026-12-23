import { notFound } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { tenancyFacts } from "@/lib/legals/store";
import { londonDay } from "@/lib/time";

import { TenancyForm } from "../../TenancyForm";

export const metadata = { title: "Edit a tenancy" };

export default async function EditTenancyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const t = await prisma.tenancy.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { address: true } } } });
  if (!t) notFound();
  const f = tenancyFacts(t);
  const day = (d: string | null) => d ?? "";
  const initial = {
    tenants: t.tenants, phone: t.phone ? displayPhone(t.phone) : "", email: t.email ?? "", rent: String(t.rent), rentDay: String(t.rentDay), startOn: f.startOn, rentChangedOn: day(f.rentChangedOn),
    rightToRentOn: day(f.rightToRentOn), rightToRentUntil: day(f.rightToRentUntil), termsOn: day(f.termsOn),
    deposit: t.depositPence === null ? "" : String(t.depositPence / 100), depositOn: day(f.depositOn), protectedOn: day(f.protectedOn), depositScheme: t.depositScheme, depositInfoOn: day(f.depositInfoOn),
    link: t.link ?? "", notes: t.notes,
  };
  return (
    <>
      <PageTitle title={street(t.property.address)} subtitle="Edit the tenancy" />
      <Card className="max-w-2xl p-6"><TenancyForm tenancyId={t.id} propertyId={t.propertyId} initial={initial} today={londonDay()} /></Card>
    </>
  );
}
