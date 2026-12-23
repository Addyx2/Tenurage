import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { stoppedTextsAt } from "@/lib/linkbot/sms";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { applicantSchema } from "@/lib/validation";

/** Adds an applicant, or saves changes to one when the values have their recordId. With an enquiryId or a contactId (from the Directory), those enquiries and their texts become theirs. A new one has to be for a listing: listingId, or the one the enquiry is about. */
export async function saveApplicant(by: Actor, values: Record<string, string>): Promise<Saved> {
  const { agencyId } = by;
  const about = !values.recordId && !values.listingId && values.enquiryId ? await prisma.enquiry.findFirst({ where: { id: values.enquiryId, agencyId }, select: { propertyId: true } }) : null;
  const listingId = values.recordId ? null : values.listingId || about?.propertyId;
  const listing = listingId ? await prisma.property.findFirst({ where: { id: listingId, agencyId, status: { notIn: ["SOLD", "LET"] } }, select: { id: true, market: true } }) : null;
  if (!values.recordId && !listing) return wrong("Choose the listing they're interested in.");
  const parsed = applicantSchema.safeParse(listing ? { market: listing.market, ...values } : values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  const d = parsed.data;
  const phone = d.phone ? toE164(d.phone) : null;
  if (d.phone && !phone) return wrong("Enter a mobile number Tenurage can text, e.g. 07700 900123");
  if (!phone && !d.email) return wrong("Add a mobile or an email, so you can reach them");
  const id = values.recordId ?? "";
  const before = id ? await prisma.applicant.findFirst({ where: { id, agencyId } }) : null;
  if (id && !before) return wrong("That applicant isn't there any more.");
  // A second record with the same mobile would split their texts between two people.
  const twin = phone ? await prisma.applicant.findFirst({ where: { agencyId, phone, status: { not: "ARCHIVED" }, ...(id ? { id: { not: id } } : {}) } }) : null;
  if (twin && twin.phone !== before?.phone) return wrong(`${twin.firstName} ${twin.lastName} already has that mobile.`);
  if (listing && listing.market !== d.market) return wrong(`That listing is ${listing.market === "SALE" ? "for sale, so choose Buy" : "to let, so choose Rent"}.`);
  const marketing = !before && values.marketing === "on";
  const marketingHow = (values.marketingHow ?? "").trim().slice(0, 200);
  if (marketing && !marketingHow) return wrong("Say how they agreed to marketing texts, e.g. ticked the box on the website form.");
  // Already agreed as a contact: they keep the day they did.
  const contact = marketing && values.contactId ? await prisma.contact.findFirst({ where: { id: values.contactId, agencyId, marketingHow }, select: { marketingAt: true } }) : null;
  const data = {
    firstName: d.firstName,
    lastName: d.lastName,
    phone,
    email: d.email || null,
    market: d.market,
    minBedrooms: d.minBedrooms,
    maxPrice: d.maxPrice,
    areas: d.areas.split(/[\n,]/).map((a) => a.trim()).filter(Boolean).slice(0, 12),
    notes: d.notes,
  };
  // STOP belongs to the number, not the record: a new number starts afresh, unless it too has opted out.
  const moved = phone !== (before?.phone ?? null);
  const optOut = moved ? { smsOptOutAt: phone ? await stoppedTextsAt(agencyId, phone) : null } : {};
  const applicant = before ? await prisma.applicant.update({ where: { id }, data: { ...data, ...optOut } }) : await prisma.applicant.create({ data: { agencyId, ...data, ...optOut, ...(marketing ? { marketingAt: contact?.marketingAt ?? new Date(), marketingHow } : {}), listings: { create: { propertyId: listing!.id } } } });
  await recordAudit(by, { action: before ? "applicant.update" : "applicant.create", summary: `${before ? "Edited" : "Added"} applicant ${applicant.firstName} ${applicant.lastName}`, targetType: "applicant", targetId: applicant.id });
  // Added from the Directory: what they've asked before is theirs.
  if (values.contactId && !before) await prisma.enquiry.updateMany({ where: { agencyId, contactId: values.contactId, applicantId: null }, data: { applicantId: applicant.id } });
  // Added from an enquiry: it's theirs now, and so are the texts sent from that number before Tenurage knew them.
  if ((values.enquiryId || values.contactId) && !before) {
    if (values.enquiryId) await prisma.enquiry.updateMany({ where: { id: values.enquiryId, agencyId }, data: { applicantId: applicant.id, name: `${applicant.firstName} ${applicant.lastName}` } });
    if (phone) await prisma.smsMessage.updateMany({ where: { agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
    if (phone) await prisma.pushCall.updateMany({ where: { agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
  }
  return { ok: true, id: applicant.id };
}
