import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { personByKey, personByPhone, type Person } from "@/lib/push/people";

/** A property's address, or null if it isn't this agency's. */
export async function addressOf(agencyId: string, propertyId: unknown): Promise<string | null> {
  if (!propertyId) return null;
  return (await prisma.property.findFirst({ where: { id: String(propertyId), agencyId }, select: { address: true } }))?.address ?? null;
}

export async function partnerName(agencyId: string, id: unknown): Promise<string | null> {
  if (!id) return null;
  return (await prisma.partner.findFirst({ where: { id: String(id), agencyId }, select: { name: true } }))?.name ?? null;
}

export async function memberName(agencyId: string, id: unknown): Promise<string | null> {
  if (!id) return null;
  const u = await prisma.user.findFirst({ where: { id: String(id), agencyId, deactivatedAt: null }, select: { firstName: true, lastName: true } });
  return u ? `${u.firstName} ${u.lastName}` : null;
}

export async function applicantName(agencyId: string, id: unknown): Promise<string | null> {
  if (!id) return null;
  const a = await prisma.applicant.findFirst({ where: { id: String(id), agencyId }, select: { firstName: true, lastName: true } });
  return a ? `${a.firstName} ${a.lastName}` : null;
}

export const whoTo = (agencyId: string, person: unknown): Promise<Person | null> => {
  const who = String(person);
  return /^[+\d\s()-]{10,20}$/.test(who) ? personByPhone(agencyId, who) : personByKey(agencyId, who);
};
export const whoLine = (p: Person) => (p.kind === "other" && p.phone && p.name !== displayPhone(p.phone) ? `${p.name} on ${displayPhone(p.phone)}` : p.name);

const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const at = (d: Date | null) => (d ? stamp.format(d) : null);
