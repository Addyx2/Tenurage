import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { OPT_WORD, optOutWord } from "@/lib/linkbot/sms";
import { partnerTrade } from "@/lib/partners";
import { londonDay } from "@/lib/time";

import { contactRole } from "./kinds";
import { joinUp, type DirectoryPerson, type Held } from "./match";

// The Directory: everyone outside Teamline whose details the agency holds,
// once each. It's read from where they're already kept (applicants, tenancies,
// landlords, partners), plus the Contact table for people held nowhere else,
// so there's no second copy to go out of date.

/** Tied to a listing: they enquired about it, viewed it, offered, or the office put them on it. */
const onAListing: Prisma.ApplicantWhereInput = {
  OR: [
    { listings: { some: {} } },
    { viewings: { some: { status: { in: ["BOOKED", "DONE", "NO_SHOW"] } } } },
    { deals: { some: {} } },
    { enquiries: { some: { propertyId: { not: null } } } },
  ],
};

const street = (address: string) => address.split(",")[0]!.trim();
const latest = (...d: (Date | null | undefined)[]) => new Date(Math.max(...d.map((x) => x?.getTime() ?? 0)));

/** Everyone, by name. People with no name yet come last. */
export async function directory(agencyId: string, now = new Date()): Promise<DirectoryPerson[]> {
  const where = { agencyId };
  const [applicants, tied, tenancies, landlords, partners, contacts, texts, viewings, enquiries, opts] = await Promise.all([
    prisma.applicant.findMany({ where, select: { id: true, firstName: true, lastName: true, phone: true, email: true, market: true, status: true, updatedAt: true, smsOptOutAt: true } }),
    prisma.applicant.findMany({ where: { agencyId, ...onAListing }, select: { id: true } }),
    prisma.tenancy.findMany({ where, orderBy: { startOn: "desc" }, select: { id: true, tenants: true, phone: true, email: true, endOn: true, updatedAt: true, property: { select: { address: true } } } }),
    prisma.landlord.findMany({ where, select: { id: true, name: true, phone: true, email: true, archivedAt: true, updatedAt: true } }),
    prisma.partner.findMany({ where, select: { id: true, name: true, phone: true, email: true, kind: true, trade: true, archivedAt: true, updatedAt: true } }),
    prisma.contact.findMany({ where }),
    prisma.smsMessage.groupBy({ by: ["phone"], where: { agencyId, userId: null }, _max: { createdAt: true } }),
    prisma.viewing.groupBy({ by: ["applicantId"], where: { agencyId, applicantId: { not: null } }, _max: { startAt: true } }),
    prisma.enquiry.groupBy({ by: ["applicantId", "contactId"], where: { agencyId, OR: [{ applicantId: { not: null } }, { contactId: { not: null } }] }, _max: { createdAt: true } }),
    prisma.smsMessage.findMany({ where: { agencyId, userId: null, applicantId: null, direction: "IN", code: OPT_WORD }, orderBy: { createdAt: "asc" }, select: { phone: true, body: true } }),
  ]);
  const listed = new Set(tied.map((a) => a.id));
  const texted = new Map(texts.map((t) => [t.phone, t._max.createdAt]));
  const viewed = new Map(viewings.map((v) => [v.applicantId, v._max.startAt]));
  const asked = new Map<string | null, Date | null>();
  for (const e of enquiries) for (const id of [e.applicantId, e.contactId]) if (id) asked.set(id, latest(asked.get(id), e._max.createdAt));
  // The last word from a number is what counts.
  const stops = new Map(opts.map((o) => [o.phone, optOutWord(o.body) === "stop"]));
  const stopped = (phone: string | null) => !!phone && !!stops.get(phone);
  const today = londonDay(now);

  const held: Held[] = [
    ...applicants.map((a): Held => {
      const phone = toE164(a.phone);
      const past = a.status === "ARCHIVED";
      const on = listed.has(a.id) && !past;
      return { type: "applicant", id: a.id, name: `${a.firstName} ${a.lastName}`.trim(), phone, email: a.email, role: past ? "Past applicant" : on ? "Applicant" : `Looking to ${a.market === "SALE" ? "buy" : "rent"}, no listing yet`, group: on || past ? "applicants" : "looking", href: `/applicants/${a.id}`, lastAt: latest(a.updatedAt, viewed.get(a.id), asked.get(a.id), phone ? texted.get(phone) : null), reviewed: !on, stopped: !!a.smsOptOutAt };
    }),
    ...tenancies.map((t): Held => ({ type: "tenancy", id: t.id, name: t.tenants, phone: toE164(t.phone), email: t.email, role: `${t.endOn && t.endOn.toISOString().slice(0, 10) < today ? "Past tenant" : "Tenant"} at ${street(t.property.address)}`, group: "tenants", href: `/legals/${t.id}`, lastAt: t.updatedAt, reviewed: false, stopped: stopped(toE164(t.phone)) })),
    ...landlords.map((l): Held => ({ type: "landlord", id: l.id, name: l.name, phone: toE164(l.phone), email: l.email, role: l.archivedAt ? "Past landlord" : "Landlord", group: "landlords", href: `/legals/landlords/${l.id}`, lastAt: l.updatedAt, reviewed: false, stopped: stopped(toE164(l.phone)) })),
    ...partners.map((p): Held => ({ type: "partner", id: p.id, name: p.name, phone: toE164(p.phone), email: p.email, role: p.archivedAt ? "Past partner" : partnerTrade(p), group: "partners", href: `/partners/${p.id}`, lastAt: p.updatedAt, reviewed: false, stopped: stopped(toE164(p.phone)) })),
    ...contacts.map((c): Held => ({ type: "contact", id: c.id, name: c.name, phone: c.phone, email: c.email, role: contactRole(c.kind), group: "enquiring", href: `/directory/contact-${c.id}`, lastAt: latest(c.checkedAt, asked.get(c.id), c.phone ? texted.get(c.phone) : null), reviewed: true, stopped: stopped(c.phone) })),
  ];
  return joinUp(held, now).sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }));
}

/** One person, from the key of any record of theirs: "landlord-<id>". */
export const inDirectory = async (agencyId: string, key: string) => (await directory(agencyId)).find((p) => p.held.some((h) => `${h.type}-${h.id}` === key)) ?? null;

/** Those a search would find: words in their name, role or email, or part of their number. */
export function searchPeople(people: DirectoryPerson[], q: string): DirectoryPerson[] {
  const text = q.trim().toLowerCase();
  if (!text) return people;
  const digits = text.replace(/[\s()+-]/g, "").replace(/^(00)?44|^0/, "");
  const number = /^\d{3,}$/.test(digits) ? digits : null;
  return people.filter((p) => p.held.some((h) => (number ? h.phone?.includes(number) : text.split(/\s+/).every((w) => `${h.name} ${h.role} ${h.email ?? ""}`.toLowerCase().includes(w)))));
}
