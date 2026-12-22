import type { Prisma } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { slotLabel } from "@/lib/linkbot/campaign";
import { matches, money } from "@/lib/matching";
import { nameOf } from "@/lib/reception/triage";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

// Who's interested in each listing. Every applicant is tied to at least one. Nobody has to keep a list: anyone who has
// enquired about it, booked or been to a viewing, or made an offer is on it.
// The office can put someone on by hand too. Being texted about it by Swarmp
// Push isn't interest until they answer.

export interface Interested {
  key: string;
  /** Null for someone in Reception or Disposition who isn't an applicant yet. */
  applicantId: string | null;
  name: string;
  phone: string | null;
  href: string;
  /** How far along they are with this listing, e.g. "Viewed" or "Offered £1,450 pcm". */
  how: string;
  /** What they're looking for, or null when nobody has asked them. */
  wants: string | null;
  /** The enquiry to make an applicant from. */
  enquiryId: string | null;
  /** On it only because the office put them there, so they can be taken off. */
  byHand: boolean;
}

/** Enquiries from someone who might want the place, not about a repair or a complaint. */
const INTEREST = ["viewing", "search", "offer", "question", "other"];
/** How keen each thing shows someone to be. The highest is what's said about them. */
const RANK = { agreed: 8, offered: 7, booked: 6, offerOver: 5, viewed: 4, missed: 3, cancelled: 2, enquired: 1, added: 0 };
/** What ties someone to a listing by itself. */
const BY_THEMSELVES: Prisma.ApplicantWhereInput[] = [{ viewings: { some: {} } }, { deals: { some: {} } }, { enquiries: { some: { propertyId: { not: null }, kind: { in: INTEREST } } } }];
/** Applicants tied to a listing, whether or not it's still on the market. Someone imported can have none yet. */
export const onAListing: Prisma.ApplicantWhereInput = { OR: [...BY_THEMSELVES, { listings: { some: {} } }] };
const OFFER_OVER: Record<string, string> = { DECLINED: "Offer declined", WITHDRAWN: "Withdrew their offer", FALLEN_THROUGH: "Offer fell through" };

/** Everyone interested in each of these listings, keenest first. Every listing asked for has an entry. */
export async function interestedIn(agencyId: string, propertyIds: string[], now = new Date()): Promise<Map<string, Interested[]>> {
  const where = { agencyId, propertyId: { in: propertyIds } };
  const applicant = { select: { id: true, firstName: true, lastName: true, phone: true, email: true, status: true, market: true, minBedrooms: true, maxPrice: true } } as const;
  const [deals, viewings, enquiries, added] = await Promise.all([
    prisma.deal.findMany({ where, include: { applicant }, orderBy: { createdAt: "desc" } }),
    prisma.viewing.findMany({ where: { ...where, applicantId: { not: null }, status: { in: ["BOOKED", "DONE", "NO_SHOW", "CANCELLED"] } }, include: { applicant }, orderBy: { startAt: "desc" } }),
    prisma.enquiry.findMany({ where: { ...where, kind: { in: INTEREST } }, include: { applicant }, orderBy: { createdAt: "desc" } }),
    prisma.listingApplicant.findMany({ where: { propertyId: { in: propertyIds }, property: { agencyId } }, include: { applicant }, orderBy: { createdAt: "desc" } }),
  ]);

  type Row = Interested & { rank: number; phone: string | null; email: string | null };
  const found = new Map<string, Row[]>(propertyIds.map((id) => [id, []]));
  const put = (propertyId: string, a: (typeof deals)[number]["applicant"], rank: number, how: string, other?: { key: string; name: string; phone: string | null; email: string | null; href: string; enquiryId?: string }) => {
    const rows = found.get(propertyId)!;
    if (a?.status === "ARCHIVED" || (!a && !other)) return;
    const phone = a ? a.phone : other!.phone;
    const email = (a ? a.email : other!.email)?.toLowerCase() ?? null;
    // One person can enquire twice, or offer before they're an applicant.
    const same = rows.find((r) => (a && r.applicantId ? r.applicantId === a.id : (!!phone && r.phone === phone) || (!!email && r.email === email)));
    const who = a
      ? { key: a.id, applicantId: a.id, name: `${a.firstName} ${a.lastName}`, phone, email, href: `/applicants/${a.id}`, enquiryId: null, wants: `${a.market === "SALE" ? "Buy" : "Rent"} · ${a.minBedrooms}+ bed · up to ${money(a.maxPrice, a.market)}` }
      : { key: other!.key, applicantId: null, name: other!.name, phone, email, href: other!.href, enquiryId: other!.enquiryId ?? null, wants: null };
    if (!same) rows.push({ ...who, how, rank, byHand: rank === RANK.added });
    else {
      if (a && !same.applicantId) Object.assign(same, who);
      else if (!same.applicantId) same.enquiryId ??= who.enquiryId;
      if (rank > same.rank) Object.assign(same, { how, rank });
      if (rank > RANK.added) same.byHand = false;
    }
  };

  for (const d of deals) {
    // Someone deleted from Applicants leaves their offer behind, without who made it.
    if (!d.applicant && !d.phone && !d.email && d.name === "Someone") continue;
    const [rank, how] = d.stage === "OFFERED" ? [RANK.offered, `Offered ${money(d.amount, d.market)}`] : d.stage === "ACCEPTED" || d.stage === "COMPLETED" ? [RANK.agreed, "Offer accepted"] : [RANK.offerOver, OFFER_OVER[d.stage] ?? "Offer closed"];
    put(d.propertyId, d.applicant, rank, how, { key: d.id, name: d.name, phone: d.phone, email: d.email, href: `/disposition/${d.id}` });
  }
  for (const v of viewings) {
    if (v.status === "BOOKED" && v.startAt > now) put(v.propertyId, v.applicant, RANK.booked, `Viewing ${slotLabel(v.startAt)}`);
    else if (v.status === "CANCELLED") put(v.propertyId, v.applicant, RANK.cancelled, "Viewing cancelled");
    else if (v.status === "NO_SHOW") put(v.propertyId, v.applicant, RANK.missed, "Missed their viewing");
    else put(v.propertyId, v.applicant, RANK.viewed, v.interest ? `Viewed, interest ${v.interest} out of 5` : "Viewed");
  }
  for (const e of enquiries) put(e.propertyId!, e.applicant, RANK.enquired, "Enquired", { key: e.id, name: nameOf({ name: e.name, phone: e.phone, email: e.email }), phone: e.phone, email: e.email, href: `/reception/${e.id}`, enquiryId: e.id });
  for (const l of added) put(l.propertyId, l.applicant, RANK.added, "Interested");

  return new Map([...found].map(([id, rows]) => [id, rows.sort((x, y) => y.rank - x.rank).map(({ rank: _r, email: _e, ...i }) => i)]));
}

/** Active applicants a listing would suit who haven't shown an interest in it, best first. */
export function couldSuit<A extends Parameters<typeof matches>[1][number]>(property: Parameters<typeof matches>[0], applicants: A[], interested: Interested[]): A[] {
  const on = new Set(interested.map((i) => i.applicantId));
  return matches(property, applicants.filter((a) => !on.has(a.id)));
}

/** Puts an applicant on a listing, or takes off one who was put there by hand. They can't be left without one. */
export async function setOnListing(by: Actor, propertyId: string, applicantId: string, on: boolean): Promise<Saved> {
  const [property, applicant] = await Promise.all([
    prisma.property.findFirst({ where: { id: propertyId, agencyId: by.agencyId }, select: { address: true, market: true, status: true } }),
    prisma.applicant.findFirst({ where: { id: applicantId, agencyId: by.agencyId }, select: { firstName: true, lastName: true, market: true, status: true } }),
  ]);
  if (!property) return wrong("That listing isn't there any more.");
  if (!applicant) return wrong("That applicant isn't there any more.");
  const name = `${applicant.firstName} ${applicant.lastName}`;
  const key = { propertyId, applicantId };
  if (on) {
    if (property.status === "SOLD" || property.status === "LET") return wrong("That one isn't a listing any more.");
    if (applicant.status === "ARCHIVED") return wrong(`${name} is archived. Make them active first.`);
    if (applicant.market !== property.market) return wrong(`${name} is looking to ${applicant.market === "SALE" ? "buy" : "rent"}, and this one is ${property.market === "SALE" ? "for sale" : "to let"}.`);
    await prisma.listingApplicant.upsert({ where: { propertyId_applicantId: key }, create: key, update: {} });
  } else {
    const byHand = await prisma.listingApplicant.findUnique({ where: { propertyId_applicantId: key } });
    if (!byHand) return wrong(`${name} is on this listing because they enquired, viewed or offered, so they stay on it.`);
    const elsewhere = await prisma.applicant.count({ where: { id: applicantId, OR: [...BY_THEMSELVES, { listings: { some: { propertyId: { not: propertyId } } } }] } });
    if (!elsewhere) return wrong(`This is the only listing ${name} is on. Put them on another first, or archive them.`);
    await prisma.listingApplicant.deleteMany({ where: key });
  }
  await recordAudit(by, { action: on ? "listing.applicant.add" : "listing.applicant.remove", summary: `${on ? "Put" : "Took"} ${name} ${on ? "on" : "off"} the listing at ${property.address}`, targetType: "applicant", targetId: applicantId });
  return { ok: true, id: propertyId };
}
