import { prisma } from "@/lib/db";
import { displayPhone, toE164 } from "@/lib/integrations/phone";
import { applicantByPhone, officeUserByMobile } from "@/lib/linkbot/sms";
import { partnerTrade } from "@/lib/partners";

// Who Swarmp Push texts and calls: Teamline (the agency's own people),
// applicants, partners, landlords, or anyone with a UK number. A number that belongs to
// someone the agency knows is always treated as that person, so their
// conversation, and any STOP, is found however they were picked.

export interface Person {
  kind: "team" | "applicant" | "other";
  /** Their user or applicant id; none for anyone else. */
  id?: string;
  name: string;
  /** What to call them: a first name, or the firm. */
  first: string;
  /** What they are to the agency: "Negotiator", "Applicant", "Gas engineer". */
  role: string;
  phone: string | null;
  /** Their conversation is at /push/texts/<key>. */
  key: string;
}

export const phoneKey = (phone: string) => `phone-${phone.replace(/\D/g, "")}`;

const team = (u: { id: string; firstName: string; lastName: string; role: string; mobile: string | null }): Person => ({ kind: "team", id: u.id, name: `${u.firstName} ${u.lastName}`, first: u.firstName, role: u.role === "ADMIN" ? "Admin" : "Negotiator", phone: u.mobile, key: `user-${u.id}` });
const applicant = (a: { id: string; firstName: string; lastName: string; phone: string | null }): Person => ({ kind: "applicant", id: a.id, name: `${a.firstName} ${a.lastName}`, first: a.firstName, role: "Applicant", phone: toE164(a.phone), key: a.id });

export async function personByPhone(agencyId: string, raw: string, name = ""): Promise<Person | null> {
  const phone = toE164(raw);
  if (!phone) return null;
  const known = await officeUserByMobile(agencyId, phone);
  if (known) return team(known);
  const a = await applicantByPhone(agencyId, phone);
  if (a) return applicant(a);
  const partner = await prisma.partner.findFirst({ where: { agencyId, phone, archivedAt: null } });
  const landlord = partner ? null : await prisma.landlord.findFirst({ where: { agencyId, phone, archivedAt: null } });
  const given = name.trim().slice(0, 80);
  const called = partner?.name ?? landlord?.name ?? (given || (await lastName(agencyId, phone)));
  return { kind: "other", name: called || displayPhone(phone), first: (partner ?? landlord)?.contact.split(" ")[0] || called, role: partner ? partnerTrade(partner) : landlord ? "Landlord" : displayPhone(phone), phone, key: phoneKey(phone) };
}

/** What they were called last time: when rung, or when they got in touch. */
async function lastName(agencyId: string, phone: string): Promise<string> {
  const call = await prisma.pushCall.findFirst({ where: { agencyId, phone, name: { not: "" } }, orderBy: { createdAt: "desc" }, select: { name: true } });
  return call?.name ?? (await prisma.enquiry.findFirst({ where: { agencyId, phone, name: { not: "" } }, orderBy: { createdAt: "desc" }, select: { name: true } }))?.name ?? "";
}

/** Finds someone from their key, or from a link: "user:<id>", "applicant:<id>", "partner:<id>", "phone-447700900123". */
export async function personByKey(agencyId: string, key: string, name = ""): Promise<Person | null> {
  const [, kind, rest] = /^(user|applicant|partner|phone)[-:](.+)$/.exec(key) ?? [null, "applicant", key];
  if (kind === "phone") return personByPhone(agencyId, `+${rest!.replace(/\D/g, "")}`, name);
  if (kind === "user") {
    const u = await prisma.user.findFirst({ where: { id: rest, agencyId, deactivatedAt: null } });
    return u ? team(u) : null;
  }
  if (kind === "partner") {
    const p = await prisma.partner.findFirst({ where: { id: rest, agencyId } });
    return p?.phone ? personByPhone(agencyId, p.phone, p.name) : null;
  }
  const a = await prisma.applicant.findFirst({ where: { id: rest, agencyId } });
  return a ? applicant(a) : null;
}
