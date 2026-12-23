import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";

import { RepairForm } from "../RepairForm";

export const metadata = { title: "Log a repair" };

export default async function NewRepairPage({ searchParams }: { searchParams: Promise<{ enquiry?: string; property?: string; asset?: string }> }) {
  const user = await requireUser();
  const { enquiry, property, asset } = await searchParams;
  const [properties, e] = await Promise.all([
    prisma.property.findMany({ where: { agencyId: user.agencyId }, select: { id: true, address: true }, orderBy: { address: "asc" } }),
    enquiry ? prisma.enquiry.findFirst({ where: { id: enquiry, agencyId: user.agencyId } }) : null,
  ]);
  // From Reception: start with what the enquiry already says.
  const initial: Record<string, string> = e
    ? { propertyId: e.propertyId ?? "", details: e.message, urgency: e.urgent ? "EMERGENCY" : "ROUTINE", reporterName: e.name, reporterPhone: e.phone ? displayPhone(e.phone) : "", reporterEmail: e.email ?? "" }
    : { propertyId: properties.some((p) => p.id === property) ? property! : "", assetId: asset ?? "" };
  return (
    <>
      <PageTitle title="Log a repair" description="Then choose who fixes it and book the visit." />
      <Card className="max-w-2xl p-6"><RepairForm properties={properties} initial={initial} enquiryId={e?.id} /></Card>
    </>
  );
}
