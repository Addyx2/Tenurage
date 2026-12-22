import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { stoppedTextsAt } from "@/lib/linkbot/sms";
import { setOnListing } from "@/lib/listing-applicants";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { applicantSchema } from "@/lib/validation";

/** Adds an applicant, or saves changes to one when the values have their recordId. With an enquiryId, that enquiry and its texts become theirs. With a listingId, a new one goes on that listing. */
export async function saveApplicant(by: Actor, values: Record<string, string>): Promise<Saved> {
  const { agencyId } = by;
  const parsed = applicantSchema.safeParse(values);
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
  const listing = !before && values.listingId ? await prisma.property.findFirst({ where: { id: values.listingId, agencyId }, select: { market: true } }) : null;
  if (listing && listing.market !== d.market) return wrong(`That listing is ${listing.market === "SALE" ? "for sale, so choose Buy" : "to let, so choose Rent"}.`);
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
  const applicant = before ? await prisma.applicant.update({ where: { id }, data: { ...data, ...optOut } }) : await prisma.applicant.create({ data: { agencyId, ...data, ...optOut } });
  await recordAudit(by, { action: before ? "applicant.update" : "applicant.create", summary: `${before ? "Edited" : "Added"} applicant ${applicant.firstName} ${applicant.lastName}`, targetType: "applicant", targetId: applicant.id });
  if (listing) await setOnListing(by, values.listingId!, applicant.id, true);
  // Added from an enquiry: it's theirs now, and so are the texts sent from that number before Tenurage knew them.
  if (values.enquiryId && !before) {
    await prisma.enquiry.updateMany({ where: { id: values.enquiryId, agencyId }, data: { applicantId: applicant.id, name: `${applicant.firstName} ${applicant.lastName}` } });
    if (phone) await prisma.smsMessage.updateMany({ where: { agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
    if (phone) await prisma.pushCall.updateMany({ where: { agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
  }
  return { ok: true, id: applicant.id };
}
