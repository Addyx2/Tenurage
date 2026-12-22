import type { Prisma } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { slotLabel } from "@/lib/linkbot/campaign";
import { OPT_WORD, stoppedTextsAt } from "@/lib/linkbot/sms";
import { linesOf, script } from "@/lib/live/think";
import { money } from "@/lib/matching";
import { SOURCE_LABEL } from "@/lib/reception/enquiries";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { cancelBooking } from "@/lib/viewings";

import { contactRole } from "./kinds";
import type { DirectoryPerson, RecordType } from "./match";
import { directory } from "./people";

// What people can ask an agency for: a copy of what's held about them, and to
// have it erased. Both start from their records in the Directory, then follow
// their number and email to everything else.

export interface Person extends DirectoryPerson {
  /** Others with the same number or email: anything known only by that could be theirs. */
  sharedWith: string[];
}

export async function personInDirectory(agencyId: string, key: string): Promise<Person | null> {
  const all = await directory(agencyId);
  const p = all.find((x) => x.held.some((h) => `${h.type}-${h.id}` === key));
  if (!p) return null;
  const phones = new Set(p.held.map((h) => h.phone).filter(Boolean));
  const emails = new Set(p.held.map((h) => h.email?.toLowerCase()).filter(Boolean));
  const sharedWith = all.filter((x) => x !== p && x.held.some((h) => phones.has(h.phone) || emails.has(h.email?.toLowerCase()))).map((x) => x.name || "someone with no name");
  return { ...p, sharedWith };
}

const idsOf = (p: Person, type: RecordType) => p.held.filter((h) => h.type === type).map((h) => h.id);

/** How to find what belongs to them. By number and email only when nobody else has the same one, or when `shared` says to look anyway. */
function theirs(p: Person, shared: boolean) {
  const alone = shared || !p.sharedWith.length;
  const phones = alone ? [...new Set(p.held.map((h) => h.phone).filter((x): x is string => !!x))] : [];
  const emails = alone ? [...new Set(p.held.map((h) => h.email).filter((x): x is string => !!x))] : [];
  const applicantId = { in: idsOf(p, "applicant") };
  const contactId = { in: idsOf(p, "contact") };
  const reached = [...(phones.length ? [{ phone: { in: phones } }] : []), ...emails.map((e) => ({ email: { equals: e, mode: "insensitive" as const } }))];
  return {
    phones,
    enquiry: { OR: [{ applicantId }, { contactId }, ...reached] } satisfies Prisma.EnquiryWhereInput,
    deal: { OR: [{ applicantId }, ...reached] } satisfies Prisma.DealWhereInput,
    // Texts and calls belong to a record, or to a number with no record.
    message: { userId: null, OR: [{ applicantId }, ...(phones.length ? [{ applicantId: null, phone: { in: phones } }] : [])] },
    repair: { OR: [...(phones.length ? [{ reporterPhone: { in: phones } }] : []), ...emails.map((e) => ({ reporterEmail: { equals: e, mode: "insensitive" as const } }))] } satisfies Prisma.RepairWhereInput,
  };
}

/** Everything found about one person, newest first. */
export async function heldAbout(agencyId: string, p: Person) {
  const where = theirs(p, true);
  const newest = { orderBy: { createdAt: "desc" as const } };
  const property = { select: { address: true } } as const;
  const [applicants, contacts, landlords, partners, tenancies, enquiries, viewings, deals, texts, calls, talks, repairs] = await Promise.all([
    prisma.applicant.findMany({ where: { agencyId, id: { in: idsOf(p, "applicant") } } }),
    prisma.contact.findMany({ where: { agencyId, id: { in: idsOf(p, "contact") } } }),
    prisma.landlord.findMany({ where: { agencyId, id: { in: idsOf(p, "landlord") } } }),
    prisma.partner.findMany({ where: { agencyId, id: { in: idsOf(p, "partner") } } }),
    prisma.tenancy.findMany({ where: { agencyId, id: { in: idsOf(p, "tenancy") } }, include: { property } }),
    prisma.enquiry.findMany({ where: { agencyId, ...where.enquiry }, include: { property }, ...newest }),
    prisma.viewing.findMany({ where: { agencyId, applicantId: { in: idsOf(p, "applicant") } }, include: { property }, orderBy: { startAt: "desc" } }),
    prisma.deal.findMany({ where: { agencyId, ...where.deal }, include: { property }, ...newest }),
    prisma.smsMessage.findMany({ where: { agencyId, ...where.message }, ...newest }),
    prisma.pushCall.findMany({ where: { agencyId, ...where.message }, ...newest }),
    prisma.liveCall.findMany({ where: { agencyId, OR: [{ phone: { in: where.phones } }, { enquiry: where.enquiry }] }, ...newest }),
    where.repair.OR.length ? prisma.repair.findMany({ where: { agencyId, ...where.repair }, include: { property }, ...newest }) : [],
  ]);
  return { applicants, contacts, landlords, partners, tenancies, enquiries, viewings, deals, texts, calls, talks, repairs };
}

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** A copy of what's held about someone, in plain words, for the office to check and send them. */
export async function copyFor(by: Actor, key: string, now = new Date()): Promise<string | null> {
  const p = await personInDirectory(by.agencyId, key);
  if (!p) return null;
  const [h, agency] = await Promise.all([heldAbout(by.agencyId, p), prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId }, select: { name: true } })]);
  const lines = (rows: [string, string | null | undefined][]) => rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");
  const phone = (n: string | null) => (n ? displayPhone(n) : null);
  const section = (title: string, items: string[]) => (items.length ? [`${title.toUpperCase()}\n\n${items.join("\n\n")}`] : []);
  const text = [
    `What ${agency.name} holds in Tenurage about ${p.name || (p.phone ? displayPhone(p.phone) : p.email)}\nMade on ${day.format(now)}\nAgreed to marketing texts: ${p.marketing ? `${day.format(p.marketing.at)}, ${p.marketing.how}` : "No"}`,
    ...section("Contact details", h.contacts.map((c) => lines([["Name", c.name], ["Phone", phone(c.phone)], ["Email", c.email], ["Held as", contactRole(c.kind)], ["Where the details came from", c.source], ["Held since", day.format(c.createdAt)], ["Notes", c.notes]]))),
    ...section("Looking to buy or rent", h.applicants.map((a) => lines([["Name", `${a.firstName} ${a.lastName}`], ["Phone", phone(a.phone)], ["Email", a.email], ["Looking to", a.market === "SALE" ? "buy" : "rent"], ["Bedrooms", `${a.minBedrooms} or more`], ["Budget", money(a.maxPrice, a.market)], ["Areas", a.areas.join(", ") || "anywhere"], ["Held since", day.format(a.createdAt)], ["Asked for no texts", a.smsOptOutAt && day.format(a.smsOptOutAt)], ["Notes", a.notes]]))),
    ...section("Tenancies", h.tenancies.map((t) => lines([["Home", t.property.address], ["Tenants", t.tenants], ["Phone", phone(t.phone)], ["Email", t.email], ["Rent", `£${t.rent.toLocaleString("en-GB")} a month, due on day ${t.rentDay}`], ["Started", day.format(t.startOn)], ["Ends", t.endOn && day.format(t.endOn)], ["Right to rent checked", t.rightToRentOn && day.format(t.rightToRentOn)], ["Right to rent runs out", t.rightToRentUntil && day.format(t.rightToRentUntil)], ["Deposit", t.depositPence ? `£${(t.depositPence / 100).toFixed(2)}${t.depositScheme ? `, ${t.depositScheme}` : ""}` : null], ["Notes", t.notes]]))),
    ...section("As a landlord or seller", h.landlords.map((l) => lines([["Name", l.name], ["Ask for", l.contact], ["Phone", phone(l.phone)], ["Email", l.email], ["Address", l.address], ["Lives outside the UK", l.abroad ? "Yes" : null], ["HMRC approval", l.taxApproval], ["Identity checked", l.identityOn && day.format(l.identityOn)], ["Notes", l.notes]]))),
    ...section("As a partner", h.partners.map((x) => lines([["Name", x.name], ["Does", x.trade], ["Ask for", x.contact], ["Phone", phone(x.phone)], ["Email", x.email], ["Website", x.website], ["Areas", x.areas.join(", ")], ["Notes", x.notes]]))),
    ...section("Enquiries", h.enquiries.map((e) => lines([["When", time.format(e.createdAt)], ["How", SOURCE_LABEL[e.source as keyof typeof SOURCE_LABEL] ?? "Other"], ["Name", e.name], ["Phone", phone(e.phone)], ["Email", e.email], ["Property", e.property?.address], ["They said", e.message], ["We replied", e.reply], ["Outcome", e.outcome]]))),
    ...section("Viewings", h.viewings.map((v) => lines([["When", slotLabel(v.startAt)], ["Property", v.property.address], ["Status", v.status.toLowerCase().replace("_", " ")], ["Interest", v.interest ? `${v.interest} out of 5` : null], ["Feedback", v.feedback]]))),
    ...section("Offers", h.deals.map((d) => lines([["When", day.format(d.offeredOn)], ["Property", d.property.address], ["Name", d.name], ["Amount", money(d.amount, d.market)], ["Status", d.stage.toLowerCase().replaceAll("_", " ")], ["Conditions", d.conditions]]))),
    ...section("Repairs they reported", h.repairs.map((r) => lines([["When", day.format(r.createdAt)], ["Property", r.property.address], ["Repair", r.title], ["Details", r.details]]))),
    ...section("Texts", h.texts.map((t) => `${time.format(t.createdAt)}, ${t.direction === "IN" ? "from them" : "from us"}${t.status === "FAILED" ? " (not sent)" : ""}: ${t.body}`)),
    ...section("Calls we made", h.calls.map((c) => lines([["When", time.format(c.createdAt)], ["We said", c.message], ["They answered", c.reply]]))),
    ...section("Calls with our assistant, written down by AI", h.talks.map((c) => `${time.format(c.createdAt)}\n${script(linesOf(c))}`)),
    "Not included here: rent payments, legal notices, walkthroughs, files, documents, and messages between staff.",
  ].join("\n\n\n");
  await recordAudit(by, { action: "directory.copy", summary: "Downloaded a copy of what's held about someone", targetType: p.held[0]!.type, targetId: p.held[0]!.id });
  return `${text}\n`;
}

/** The records that stay when someone is erased, because the agency needs them for a tenancy, a sale or a let, or its own accounts. */
export const staysFor = (p: DirectoryPerson) => p.held.filter((h) => h.type !== "contact" && h.type !== "applicant");

/**
 * Erases someone for good: who they are in the Directory and as an applicant,
 * with their enquiries, texts, calls and viewings feedback. Tenancies,
 * landlords, partners and offers that were accepted stay. A STOP is kept, by
 * number alone, so they're never texted by mistake later.
 */
export async function erase(by: Actor, key: string): Promise<Saved> {
  const { agencyId } = by;
  const p = await personInDirectory(agencyId, key);
  if (!p) return wrong("They aren't in the Directory any more.");
  const [applicantIds, contactIds] = [idsOf(p, "applicant"), idsOf(p, "contact")];
  if (!applicantIds.length && !contactIds.length) return wrong(`${p.name} is ${p.held[0]!.role.toLowerCase()}, so their details stay with that record.`);
  // What's known only by number or email stays if it could be about a tenancy, or someone else's.
  const where = theirs(staysFor(p).length ? { ...p, sharedWith: ["themselves"] } : p, false);
  const stopped: string[] = [];
  for (const phone of new Set(p.held.map((h) => h.phone))) if (phone && (await stoppedTextsAt(agencyId, phone))) stopped.push(phone);
  const [booked, enquiries] = await Promise.all([
    prisma.viewing.findMany({ where: { agencyId, applicantId: { in: applicantIds }, status: "BOOKED" }, select: { id: true } }),
    prisma.enquiry.findMany({ where: { agencyId, ...where.enquiry }, select: { id: true } }),
  ]);
  for (const v of booked) await cancelBooking(agencyId, v.id);
  const enquiryId = { in: enquiries.map((e) => e.id) };
  const notStop = { OR: [{ code: null }, { code: { not: OPT_WORD } }] };
  await prisma.$transaction([
    prisma.smsMessage.deleteMany({ where: { agencyId, AND: [where.message, notStop] } }),
    prisma.pushCall.deleteMany({ where: { agencyId, ...where.message } }),
    prisma.liveCall.deleteMany({ where: { agencyId, OR: [{ enquiryId }, { phone: { in: where.phones } }] } }),
    prisma.viewingInvite.deleteMany({ where: { applicantId: { in: applicantIds }, campaign: { agencyId } } }),
    prisma.viewing.updateMany({ where: { agencyId, applicantId: { in: applicantIds } }, data: { feedback: null } }),
    // An offer that came to nothing stays on the property's record, without who made it.
    prisma.deal.updateMany({ where: { agencyId, stage: { notIn: ["ACCEPTED", "COMPLETED"] }, ...where.deal }, data: { name: "Someone", phone: null, email: null, conditions: "" } }),
    ...(where.repair.OR.length ? [prisma.repair.updateMany({ where: { agencyId, ...where.repair }, data: { reporterName: "", reporterPhone: null, reporterEmail: null } })] : []),
    prisma.enquiry.deleteMany({ where: { agencyId, id: enquiryId } }),
    prisma.auditEvent.deleteMany({ where: { agencyId, OR: [{ targetType: "applicant", targetId: { in: applicantIds } }, { targetType: "contact", targetId: { in: contactIds } }, { targetType: "enquiry", targetId: enquiryId }] } }),
    prisma.applicant.deleteMany({ where: { agencyId, id: { in: applicantIds } } }),
    prisma.contact.deleteMany({ where: { agencyId, id: { in: contactIds } } }),
    // An applicant's STOP was on their record; now it's kept against the number.
    ...stopped.map((phone) => prisma.smsMessage.create({ data: { agencyId, direction: "IN", phone, body: "STOP", code: OPT_WORD, status: "RECEIVED" } })),
  ]);
  await recordAudit(by, { action: "directory.erase", summary: "Erased someone's details" });
  return { ok: true, id: p.key };
}
