import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { londonDay } from "@/lib/time";

import { OfferForm } from "../OfferForm";

export const metadata = { title: "Record an offer" };

export default async function NewOfferPage({ searchParams }: { searchParams: Promise<{ enquiry?: string; property?: string; applicant?: string }> }) {
  const user = await requireUser();
  const q = await searchParams;
  const [properties, applicants, e] = await Promise.all([
    prisma.property.findMany({ where: { agencyId: user.agencyId, OR: [{ status: { in: ["AVAILABLE", "UNDER_OFFER", "LET_AGREED"] } }, ...(q.property ? [{ id: q.property }] : [])] }, select: { id: true, address: true, market: true, price: true }, orderBy: { address: "asc" } }),
    prisma.applicant.findMany({ where: { agencyId: user.agencyId, status: { not: "ARCHIVED" } }, select: { id: true, firstName: true, lastName: true, market: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
    q.enquiry ? prisma.enquiry.findFirst({ where: { id: q.enquiry, agencyId: user.agencyId } }) : null,
  ]);
  const has = (list: { id: string }[], id?: string | null) => (list.some((x) => x.id === id) ? id! : "");
  const initial: Record<string, string> = {
    propertyId: has(properties, e?.propertyId ?? q.property),
    applicantId: has(applicants, e?.applicantId ?? q.applicant),
    ...(e ? { name: e.name, phone: e.phone ? displayPhone(e.phone) : "", email: e.email ?? "", conditions: e.message.slice(0, 2000), offeredOn: londonDay(e.createdAt) } : {}),
  };
  return (
    <>
      <PageTitle title="Record an offer" description="On a sale or a let. You can keep several on one property until one is accepted." />
      <Card className="max-w-2xl p-6"><OfferForm properties={properties} applicants={applicants.map((a) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, market: a.market }))} initial={initial} enquiryId={e?.id} today={londonDay()} /></Card>
    </>
  );
}
