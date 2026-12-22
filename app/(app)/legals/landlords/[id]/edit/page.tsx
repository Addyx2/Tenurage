import { notFound } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { londonDay } from "@/lib/time";

import { LandlordForm } from "../../LandlordForm";

export const metadata = { title: "Edit a landlord" };

export default async function EditLandlordPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const l = await prisma.landlord.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!l) notFound();
  const initial = { kind: l.kind, name: l.name, companyNumber: l.companyNumber ?? "", contact: l.contact, phone: l.phone ? displayPhone(l.phone) : "", email: l.email ?? "", address: l.address, identityOn: day(l.identityOn) ?? "", abroad: l.abroad ? "on" : "", taxApproval: l.taxApproval, notes: l.notes };
  return (
    <>
      <PageTitle title={l.name} subtitle="Edit" />
      <Card className="max-w-2xl p-6"><LandlordForm landlordId={l.id} initial={initial} today={londonDay()} /></Card>
    </>
  );
}
