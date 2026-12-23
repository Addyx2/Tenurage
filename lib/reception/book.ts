import { aboutAsset } from "@/lib/assets/match";
import { prisma } from "@/lib/db";
import { slotLabel } from "@/lib/linkbot/campaign";
import { applicantByPhone, OPT_WORD } from "@/lib/linkbot/sms";
import { londonDay } from "@/lib/time";
import { bookSlot } from "@/lib/viewings";

import { freeTimes } from "./times";

// What Swarmp may book by itself for someone who got in touch. Who they are
// comes from the enquiry's own phone number, never from what they say, and
// every write is checked against the agency. Each returns what was booked, or
// why it wasn't in words Swarmp can act on.

export interface Caller {
  enquiryId: string;
  agencyId: string;
  phone: string;
  email: string | null;
  applicantId: string | null;
}

export type Booking = { ok: true; outcome: string; href: string; confirm: string; /** Someone still has to be found for it. */ needsPerson?: string } | { ok: false; error: string };

const audit = (agencyId: string, action: string, summary: string, targetType: string, targetId: string) => prisma.auditEvent.create({ data: { agencyId, action, summary, targetType, targetId } }).catch((error) => console.error("audit: failed to record", action, error));

const street = (address: string) => address.split(",")[0]!.trim();
const no = (error: string): Booking => ({ ok: false, error });
const calendar = (at: Date) => `/calendar?day=${londonDay(at)}`;

const fullName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? { firstName: words.slice(0, -1).join(" ").slice(0, 60), lastName: words.at(-1)!.slice(0, 60) } : null;
};

export async function bookViewing(c: Caller, address: string, time: string, name?: string): Promise<Booking> {
  const slots = await prisma.viewing.findMany({
    where: { agencyId: c.agencyId, status: "OPEN", startAt: { gt: new Date() }, property: { status: "AVAILABLE", address: { equals: address, mode: "insensitive" } } },
    include: { property: true },
    orderBy: { startAt: "asc" },
  });
  const slot = slots.find((s) => slotLabel(s.startAt) === time);
  if (!slot) return no(slots.length ? `That time isn't free. Free times there: ${slots.slice(0, 6).map((s) => slotLabel(s.startAt)).join(", ")}.` : "There are no free viewing times there. Hand it over.");
  const p = slot.property;
  let applicant = (c.applicantId ? await prisma.applicant.findFirst({ where: { id: c.applicantId, agencyId: c.agencyId, status: { not: "ARCHIVED" } } }) : null) ?? (await applicantByPhone(c.agencyId, c.phone));
  if (!applicant) {
    const called = name ? fullName(name) : null;
    if (!called) return no("Ask for their first and last name, then book it.");
    // What they want is taken from the home they asked to see, until someone knows better.
    applicant = await prisma.applicant.create({
      data: { agencyId: c.agencyId, ...called, phone: c.phone, email: c.email, market: p.market, minBedrooms: p.bedrooms, maxPrice: p.price, areas: [p.postcode.split(" ")[0]!.toUpperCase()].filter(Boolean), notes: `Added by Swarmp from an enquiry about ${p.address}. Check what they're looking for.` },
    });
    await audit(c.agencyId, "applicant.create", "Swarmp added an applicant from an enquiry", "applicant", applicant.id);
    // Their texts so far are theirs now. A STOP or START stays as it is.
    await prisma.smsMessage.updateMany({ where: { agencyId: c.agencyId, phone: c.phone, applicantId: null, userId: null, OR: [{ code: null }, { code: { not: OPT_WORD } }] }, data: { applicantId: applicant.id } });
  }
  await prisma.enquiry.updateMany({ where: { id: c.enquiryId }, data: { applicantId: applicant.id, name: `${applicant.firstName} ${applicant.lastName}`, propertyId: p.id } });
  const r = await bookSlot(c.agencyId, slot.id, applicant.id, "linkbot");
  if (!r.ok) return no(r.error);
  await audit(c.agencyId, "viewing.book", `Swarmp booked a viewing at ${p.address}`, "viewing", slot.id);
  const label = slotLabel(slot.startAt);
  return { ok: true, outcome: `Viewing at ${street(p.address)}, ${label}`, href: calendar(slot.startAt), confirm: `Your viewing at ${p.address} is booked for ${label}. Reply if you can't make it.` };
}

/** The home someone rents through the agency, by the number on the tenancy. */
export async function rentedBy(agencyId: string, phone: string) {
  const today = new Date(`${londonDay()}T00:00:00Z`);
  const t = await prisma.tenancy.findMany({ where: { agencyId, phone, startOn: { lte: today }, OR: [{ endOn: null }, { endOn: { gte: today } }] }, include: { property: true }, take: 2 });
  // Two homes on one number: a person has to ask which.
  return t.length === 1 ? { property: t[0]!.property, tenants: t[0]!.tenants } : null;
}

export async function bookRepair(c: Caller, r: { title: string; details: string; urgent: boolean; time?: string }): Promise<Booking> {
  const home = await rentedBy(c.agencyId, c.phone);
  if (!home) return no("Their number isn't on a tenancy, so the home can't be checked. Hand it over.");
  let visitAt: Date | null = null;
  if (r.time) {
    const free = await freeTimes(c.agencyId, home.property.id);
    visitAt = free.find((t) => t.label === r.time)?.at ?? null;
    if (!visitAt) return no("That time isn't free. Look the times up again and offer others.");
  }
  if (await prisma.repair.findFirst({ where: { agencyId: c.agencyId, enquiryId: c.enquiryId }, select: { id: true } })) return no("This repair is already logged. Hand it over if something has changed.");
  const label = visitAt ? slotLabel(visitAt) : null;
  // So whoever goes knows what it is: only when one thing on record fits what they said.
  const asset = aboutAsset(r.title, await prisma.asset.findMany({ where: { agencyId: c.agencyId, propertyId: home.property.id, status: "HERE" }, select: { id: true, name: true } }));
  const repair = await prisma.repair.create({
    data: {
      agencyId: c.agencyId, propertyId: home.property.id, title: r.title, details: r.details, urgency: r.urgent ? "URGENT" : "ROUTINE", reporterName: home.tenants.slice(0, 120), reporterPhone: c.phone, reporterEmail: c.email, visitAt, enquiryId: c.enquiryId, assetId: asset?.id,
      notes: { create: { byName: "Swarmp", body: `Logged from Reception.${label ? ` Visit booked for ${label}.` : ""}${asset ? ` It sounds like the ${asset.name} in Assets.` : ""}` } },
    },
  });
  await prisma.enquiry.updateMany({ where: { id: c.enquiryId }, data: { propertyId: home.property.id } });
  await prisma.enquiry.updateMany({ where: { id: c.enquiryId, name: "" }, data: { name: home.tenants.slice(0, 120) } });
  await audit(c.agencyId, "repair.create", `Swarmp logged a repair at ${home.property.address}`, "repair", repair.id);
  return {
    ok: true,
    outcome: label ? `Repair visit at ${street(home.property.address)}, ${label}` : `Repair logged at ${street(home.property.address)}`,
    href: `/maintenance/${repair.id}`,
    confirm: label ? `We've logged your repair (${r.title}) and booked a visit for ${label}. The office will confirm who's coming.` : `We've logged your repair (${r.title}). The office will be in touch to arrange a visit.`,
    needsPerson: label ? `Swarmp booked a repair visit for ${label}. Choose who's going` : "Swarmp logged a repair. Arrange the visit",
  };
}

export const APPOINTMENTS = { valuation: { title: "Valuation", mins: 60 }, call: { title: "Call", mins: 30 }, office_visit: { title: "Office visit", mins: 30 } } as const;

export async function bookAppointment(c: Caller, a: { type: keyof typeof APPOINTMENTS; time: string; name: string; address?: string; about?: string }): Promise<Booking> {
  const { title, mins } = APPOINTMENTS[a.type];
  if (a.type === "valuation" && !a.address) return no("Ask for the address to value, then book it.");
  const at = (await freeTimes(c.agencyId)).find((t) => t.label === a.time)?.at;
  if (!at) return no("That time isn't free. Look the times up again and offer others.");
  const event = await prisma.calendarEvent.create({
    data: { agencyId: c.agencyId, title: `${title}: ${a.name}`.slice(0, 120), startAt: at, endAt: new Date(at.getTime() + mins * 60_000), notes: [a.address, c.phone, a.about, "Booked by Swarmp from Reception."].filter(Boolean).join("\n") },
  });
  await prisma.enquiry.updateMany({ where: { id: c.enquiryId, name: "" }, data: { name: a.name } });
  await audit(c.agencyId, "event.create", "Swarmp added an appointment to the Calendar", "event", event.id);
  const what = a.type === "valuation" ? `valuation at ${a.address}` : a.type === "call" ? "call from us" : "visit to our office";
  return { ok: true, outcome: `${title}${a.address ? ` at ${street(a.address)}` : ""}, ${a.time}`, href: `/calendar/${event.id}`, confirm: `Your ${what} is booked for ${a.time}. Reply if you can't make it.`, needsPerson: `Swarmp booked ${a.type === "office_visit" ? "an office visit" : `a ${title.toLowerCase()}`} for ${a.time}. Choose who takes it` };
}
