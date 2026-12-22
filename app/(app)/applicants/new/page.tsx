import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";

import { ApplicantForm } from "../ApplicantForm";

export const metadata = { title: "Add an applicant" };

export default async function NewApplicantPage({ searchParams }: { searchParams: Promise<{ enquiry?: string; listing?: string }> }) {
  const user = await requireUser();
  const { enquiry, listing } = await searchParams;
  // From Reception: start with what the enquiry already says.
  const e = enquiry ? await prisma.enquiry.findFirst({ where: { id: enquiry, agencyId: user.agencyId, applicantId: null }, include: { property: { select: { market: true } } } }) : null;
  const forListing = listing ? await prisma.property.findFirst({ where: { id: listing, agencyId: user.agencyId, status: { notIn: ["SOLD", "LET"] } }, select: { id: true, address: true, market: true } }) : null;
  const [firstName = "", ...rest] = (e?.name ?? "").split(/\s+/);
  const initial = e ? { firstName, lastName: rest.join(" "), phone: e.phone ? displayPhone(e.phone) : "", email: e.email ?? "", notes: `Enquired: ${e.message}`.slice(0, 1000), ...(e.property ? { market: e.property.market } : {}) } : forListing ? { market: forListing.market } : undefined;
  return (
    <>
      <PageTitle title="Add an applicant" description={forListing ? `They go on the listing at ${forListing.address}. Tenurage also matches them to other properties as they come on.` : "Tenurage matches them to properties as they come on, and Swarmp Push can text them viewings."} />
      <Card className="max-w-2xl p-6"><ApplicantForm enquiryId={e?.id} listingId={forListing?.id} initial={initial} /></Card>
    </>
  );
}
