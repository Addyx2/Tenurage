import type { Contact } from "@prisma/client";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

import { directory } from "./people";
import { couldBeSame } from "./match";
import { isContactKind } from "./kinds";

const email = z.string().email();

/** Adds someone to the Directory, or saves changes when the values have their recordId. */
export async function saveContact(by: Actor, values: Record<string, string>): Promise<Saved> {
  const { agencyId } = by;
  const get = (k: string, max: number) => (values[k] ?? "").trim().slice(0, max);
  const id = values.recordId ?? "";
  const before = id ? await prisma.contact.findFirst({ where: { id, agencyId } }) : null;
  if (id && !before) return wrong("They aren't in the Directory any more.");
  const name = get("name", 120);
  if (!name) return wrong("Enter their name.");
  const kind = get("kind", 30) || "enquiry";
  if (!isContactKind(kind)) return wrong("Choose what they are to you.");
  const typed = get("phone", 30);
  const phone = typed ? toE164(typed) : null;
  if (typed && !phone) return wrong("That phone number doesn't look right, e.g. 07700 900123");
  const mail = get("email", 120).toLowerCase() || null;
  if (mail && !email.safeParse(mail).success) return wrong("That email address doesn't look right.");
  if (!phone && !mail) return wrong("Add a phone number or an email, so you can reach them.");
  const source = get("source", 120);
  if (!source) return wrong("Say where you got their details. They can ask you.");
  // Set here only when adding someone: after that it's on their page, with setMarketing.
  const marketing = !before && values.marketing === "on";
  const marketingHow = marketing ? get("marketingHow", 200) : "";
  if (marketing && !marketingHow) return wrong("Say how they agreed to marketing, e.g. ticked the box on the website form.");
  const twin = (await directory(agencyId)).find((p) => !p.held.some((h) => h.type === "contact" && h.id === id) && p.held.some((h) => (!!phone && h.phone === phone) || (!!mail && h.email?.toLowerCase() === mail)) && (couldBeSame(p.name, name) || p.held.some((h) => h.type === "contact" && !!phone && h.phone === phone)));
  const changed = phone !== before?.phone || mail !== before?.email;
  if (twin && changed) return wrong(`${twin.name || "Someone"} is already in the Directory with that ${phone && twin.held.some((h) => h.phone === phone) ? "number" : "email"}: ${twin.held[0]!.role}.`);
  const data = { name, kind, phone, email: mail, notes: get("notes", 2000), source, ...(marketing ? { marketingHow, marketingAt: new Date() } : {}), checkedAt: new Date() };
  const contact = before ? await prisma.contact.update({ where: { id }, data }) : await prisma.contact.create({ data: { agencyId, addedById: by.id, ...data } });
  await recordAudit(by, { action: before ? "contact.update" : "contact.create", summary: before ? "Edited someone in the Directory" : "Added someone to the Directory", targetType: "contact", targetId: contact.id });
  return { ok: true, id: contact.id };
}

/**
 * Who someone getting in touch is, for Reception: the contact their enquiry
 * belongs to, and their name if the agency knows it. Someone the agency holds
 * nowhere else is added. Teamline, applicants, tenants, landlords and partners
 * are known already.
 */
export async function recognise(agencyId: string, who: { name: string; phone: string | null; email: string | null; source: string; kind: string }): Promise<{ contactId: string | null; name: string }> {
  const { name, phone, email } = who;
  if (!phone && !email) return { contactId: null, name };
  const same = { agencyId, OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])] };
  const newest = { orderBy: { updatedAt: "desc" as const } };
  const [team, landlord, partner, tenancy, contacts] = await Promise.all([
    prisma.user.findFirst({ where: { agencyId, deactivatedAt: null, OR: [...(phone ? [{ mobile: phone }] : []), ...(email ? [{ email }] : [])] }, select: { firstName: true, lastName: true } }),
    prisma.landlord.findFirst({ where: same, ...newest, select: { name: true } }),
    prisma.partner.findFirst({ where: same, ...newest, select: { name: true } }),
    prisma.tenancy.findFirst({ where: same, orderBy: { startOn: "desc" }, select: { tenants: true } }),
    prisma.contact.findMany({ where: same }),
  ]);
  const contact = contacts.find((c) => !!phone && c.phone === phone) ?? contacts[0];
  if (contact) {
    // Fills in what was missing. What the office wrote is never changed.
    const missing: Partial<Contact> = { ...(!contact.name && name ? { name: name.slice(0, 120) } : {}), ...(!contact.phone && phone ? { phone } : {}), ...(!contact.email && email ? { email } : {}) };
    if (Object.keys(missing).length) await prisma.contact.update({ where: { id: contact.id }, data: missing });
    return { contactId: contact.id, name: name || contact.name };
  }
  const known = team ? `${team.firstName} ${team.lastName}` : (landlord?.name ?? partner?.name ?? tenancy?.tenants);
  if (known) return { contactId: null, name: name || known };
  const data = { agencyId, name: name.slice(0, 120), phone, email, source: who.source, kind: who.kind === "valuation" ? "owner" : "enquiry" };
  // Two at once from one number: the second finds the first's.
  if (phone) await prisma.contact.createMany({ data, skipDuplicates: true });
  const made = phone ? await prisma.contact.findUniqueOrThrow({ where: { agencyId_phone: { agencyId, phone } }, select: { id: true } }) : await prisma.contact.create({ data });
  return { contactId: made.id, name };
}

/** Someone Reception added goes when their last enquiry does, unless the office has made them its own. */
export async function dropIfUnused(agencyId: string, contactId: string | null): Promise<void> {
  if (contactId) await prisma.contact.deleteMany({ where: { id: contactId, agencyId, addedById: null, notes: "", marketingAt: null, enquiries: { none: {} } } });
}

/** Someone has looked, and the agency still needs these details. */
export async function stillNeeded(by: Actor, key: string): Promise<Saved> {
  const p = (await directory(by.agencyId)).find((x) => x.held.some((h) => `${h.type}-${h.id}` === key));
  if (!p) return wrong("They aren't in the Directory any more.");
  const ids = (type: string) => p.held.filter((h) => h.type === type).map((h) => h.id);
  const now = new Date();
  await prisma.contact.updateMany({ where: { agencyId: by.agencyId, id: { in: ids("contact") } }, data: { checkedAt: now } });
  await prisma.applicant.updateMany({ where: { agencyId: by.agencyId, id: { in: ids("applicant") } }, data: { updatedAt: now } });
  await recordAudit(by, { action: "directory.keep", summary: "Checked someone in the Directory: still needed", targetType: p.held[0]!.type, targetId: p.held[0]!.id });
  return { ok: true, id: p.key };
}
