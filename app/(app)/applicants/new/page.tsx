import Link from "next/link";
import { Megaphone } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { money } from "@/lib/matching";

import { ApplicantForm } from "../ApplicantForm";

export const metadata = { title: "Add an applicant" };

export default async function NewApplicantPage({ searchParams }: { searchParams: Promise<{ enquiry?: string; listing?: string; contact?: string }> }) {
  const user = await requireUser();
  const { enquiry, listing, contact } = await searchParams;
  // From Reception: start with what the enquiry already says.
  const e = enquiry ? await prisma.enquiry.findFirst({ where: { id: enquiry, agencyId: user.agencyId, applicantId: null } }) : null;
  // From the Directory: who they are.
  const c = contact && !e ? await prisma.contact.findFirst({ where: { id: contact, agencyId: user.agencyId } }) : null;
  const listings = await prisma.property.findMany({ where: { agencyId: user.agencyId, status: { notIn: ["SOLD", "LET"] } }, select: { id: true, address: true, market: true, price: true, bedrooms: true }, orderBy: { address: "asc" } });
  const chosen = listings.find((p) => p.id === (listing ?? e?.propertyId));
  const [firstName = "", ...rest] = ((e ?? c)?.name ?? "").split(/\s+/);
  const initial = {
    ...(chosen ? { listingId: chosen.id, minBedrooms: String(chosen.bedrooms) } : {}),
    ...(e ? { firstName, lastName: rest.join(" "), phone: e.phone ? displayPhone(e.phone) : "", email: e.email ?? "", notes: `Enquired: ${e.message}`.slice(0, 1000) } : {}),
    ...(c ? { firstName, lastName: rest.join(" "), phone: c.phone ? displayPhone(c.phone) : "", email: c.email ?? "", notes: c.notes.slice(0, 1000), marketing: c.marketingAt ? "on" : "", marketingHow: c.marketingHow } : {}),
  };
  return (
    <>
      <PageTitle title="Add an applicant" description="Everyone is an applicant for a listing. Tenurage also matches them to other properties as they come on." />
      {listings.length ? (
        <Card className="max-w-2xl p-6"><ApplicantForm enquiryId={e?.id} contactId={c?.id} listings={listings.map((p) => ({ id: p.id, label: `${p.address}, ${money(p.price, p.market)} ${p.market === "SALE" ? "for sale" : "to let"}` }))} initial={initial} /></Card>
      ) : <EmptyState icon={Megaphone} title="No listings yet" description="Add the property they're interested in first." action={<Link href="/properties/new" className={buttonClass}>Add a property</Link>} />}
    </>
  );
}
