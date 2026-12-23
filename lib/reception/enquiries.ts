import type { Enquiry } from "@prisma/client";

import { aiAvailable } from "@/lib/ai";
import { SWARMP_OFF } from "@/lib/assistant";
import { prisma } from "@/lib/db";
import { recognise } from "@/lib/directory/contacts";
import { sendEmail } from "@/lib/email";
import { displayPhone, toE164 } from "@/lib/integrations/phone";
import { sendAndKeep, stoppedTextsAt, textApplicant, type SmsResult } from "@/lib/linkbot/sms";

import { closeInbox, enquiryKey, renewInbox, sendEnquiryToInbox } from "@/lib/teamline/inbox";

import { propertyMentioned, triage, type Kind, type Pick } from "./triage";

// Reception. Every enquiry comes in through receiveEnquiry, whichever way it
// arrived, is triaged, and waits as NEW until someone sends it to the
// assistant (which drafts a reply: draft.ts) or to Teamline. A new source,
// such as Rightmove or Zoopla, only has to call receiveEnquiry with its own
// id for the enquiry, so one delivered twice is kept once.

export const SOURCE_LABEL = {
  text: "Text",
  linkbot: "Passed on by Swarmp Push",
  phone: "Phone call",
  email: "Email",
  walk_in: "Walk-in",
  website: "Website",
  rightmove: "Rightmove",
  zoopla: "Zoopla",
  other: "Other",
} as const;
export type Source = keyof typeof SOURCE_LABEL;
export const sourceLabel = (s: string) => SOURCE_LABEL[s as Source] ?? "Other";

/** Where the Directory says someone's details came from. */
const DETAILS_FROM: Record<Source, string> = { ...SOURCE_LABEL, linkbot: "Swarmp Push" };

const MAX_MESSAGE = 4000;

export interface NewEnquiry {
  source: Source;
  externalId?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
  message: string;
  /** When whoever took it already knows what it's about. */
  kind?: Kind;
  applicantId?: string;
}

export async function receiveEnquiry(agencyId: string, e: NewEnquiry): Promise<Enquiry> {
  const phone = e.phone ? (toE164(e.phone) ?? e.phone.trim().slice(0, 30)) : null;
  const email = e.email?.trim().toLowerCase() || null;
  const message = e.message.trim().slice(0, MAX_MESSAGE);
  if (e.externalId) {
    const before = await prisma.enquiry.findUnique({ where: { agencyId_source_externalId: { agencyId, source: e.source, externalId: e.externalId } } });
    if (before) return before;
  }
  const who = [...(e.applicantId ? [{ id: e.applicantId }] : phone ? [{ phone }] : []), ...(email && !e.applicantId ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])];
  const [applicant, properties] = await Promise.all([
    who.length ? prisma.applicant.findFirst({ where: { agencyId, status: { not: "ARCHIVED" }, OR: who }, orderBy: { updatedAt: "desc" } }) : null,
    prisma.property.findMany({ where: { agencyId, status: { not: "WITHDRAWN" } }, select: { id: true, address: true } }),
  ]);
  const t = triage(message, e.kind);
  const said = e.name?.trim().slice(0, 120) ?? "";
  const known = applicant ? { contactId: null, name: said || `${applicant.firstName} ${applicant.lastName}` } : await recognise(agencyId, { name: said, phone, email, source: DETAILS_FROM[e.source], kind: t.kind });
  const data = {
    agencyId,
    source: e.source,
    externalId: e.externalId || null,
    name: known.name.slice(0, 120),
    phone: phone ?? applicant?.phone ?? null,
    email: email ?? applicant?.email ?? null,
    message,
    kind: t.kind,
    urgent: t.urgent,
    pick: t.pick,
    pickReason: t.reason,
    applicantId: applicant?.id ?? null,
    contactId: known.contactId,
    propertyId: propertyMentioned(message, properties)?.id ?? null,
  };
  try {
    return await prisma.enquiry.create({ data });
  } catch (error) {
    // Delivered twice at the same moment: the other one is kept.
    const twin = data.externalId ? await prisma.enquiry.findUnique({ where: { agencyId_source_externalId: { agencyId, source: data.source, externalId: data.externalId } } }) : null;
    if (twin) return twin;
    throw error;
  }
}

// In one statement, so two texts landing together are both kept.
const addText = (id: string, body: string) => prisma.$executeRaw`UPDATE "Enquiry" SET "message" = RIGHT("message" || E'\\n' || ${body.trim()}, ${MAX_MESSAGE}::int) WHERE "id" = ${id}`;

/** The enquiry Swarmp is talking to this number about, if there is one. */
export const talkWith = (agencyId: string, phone: string) => prisma.enquiry.findFirst({ where: { agencyId, phone, status: "AI", auto: true }, orderBy: { createdAt: "desc" } });

/**
 * A text from someone who isn't an applicant, and whom Swarmp isn't talking
 * to. While their last enquiry is open it's added to that one, which comes
 * back to Reception if the assistant had it, because a reply drafted before
 * this text may no longer fit.
 */
export async function receiveText(agencyId: string, phone: string, body: string): Promise<{ enquiry: Enquiry; isNew: boolean }> {
  const open = await prisma.enquiry.findFirst({ where: { agencyId, phone, OR: [{ source: "text" }, { auto: true }], status: { not: "DONE" } }, orderBy: { createdAt: "desc" } });
  if (!open) return { enquiry: await receiveEnquiry(agencyId, { source: "text", phone, message: body }), isNew: true };
  await addText(open.id, body);
  const { message } = await prisma.enquiry.findUniqueOrThrow({ where: { id: open.id }, select: { message: true } });
  const properties = open.propertyId ? [] : await prisma.property.findMany({ where: { agencyId, status: { not: "WITHDRAWN" } }, select: { id: true, address: true } });
  const t = triage(message);
  await prisma.enquiry.updateMany({ where: { id: open.id, status: "AI" }, data: { status: "NEW", draft: null, draftStatus: null, draftAt: null } });
  const enquiry = await prisma.enquiry.update({
    where: { id: open.id },
    // A person already has it: why they were given it still stands.
    data: { ...(open.status === "TEAM" ? { urgent: open.urgent || t.urgent } : { kind: t.kind, urgent: t.urgent, pick: t.pick, pickReason: t.reason }), propertyId: open.propertyId ?? propertyMentioned(message, properties)?.id ?? null },
  });
  if (enquiry.status === "TEAM") await renewInbox(agencyId, enquiryKey(enquiry.id));
  return { enquiry, isNew: false };
}

/** Emails everyone in the office, when email is set up. */
export async function emailOffice(agencyId: string, subject: string, text: string, href: string) {
  const office = await prisma.user.findMany({ where: { agencyId, deactivatedAt: null }, select: { email: true } });
  await Promise.all(office.map((u) => sendEmail({ to: u.email, subject, text, href })));
}

/** Who should have it. Without AI, or a way to reply, that's always Teamline. */
export function pickOf(e: { pick: string; pickReason: string; phone: string | null; email: string | null }): { pick: Pick; reason: string } {
  if (e.pick !== "AI") return { pick: "TEAM", reason: e.pickReason };
  if (!aiAvailable()) return { pick: "TEAM", reason: SWARMP_OFF.slice(0, -1) };
  if (!e.phone && !e.email) return { pick: "TEAM", reason: "No number or email to reply to" };
  return { pick: "AI", reason: e.pickReason };
}

/** Hands an open enquiry to Teamline, to one person or whoever's free. */
export async function giveToTeam(agencyId: string, id: string, assigneeId: string | null, byUserId: string): Promise<boolean> {
  const to = assigneeId ? await prisma.user.findFirst({ where: { id: assigneeId, agencyId, deactivatedAt: null } }) : null;
  if (assigneeId && !to) return false;
  const e = await prisma.enquiry.findFirst({ where: { id, agencyId, status: { not: "DONE" } } });
  if (!e) return false;
  const moved = await prisma.enquiry.updateMany({ where: { id, agencyId, status: { not: "DONE" } }, data: { status: "TEAM", assigneeId: to?.id ?? null, routedAt: new Date(), nextAt: null, ...(e.draftStatus === "READY" ? {} : { draftStatus: null }) } });
  if (moved.count) await sendEnquiryToInbox(e, to?.id ?? null, byUserId);
  if (moved.count && to && to.id !== byUserId && to.id !== e.assigneeId) {
    await sendEmail({ to: to.email, subject: `Enquiry for you: ${e.name || e.phone || e.email || "someone new"}`, text: `You've been given an enquiry in Tenurage:\n\n"${e.message}"\n\nIt's in your Teamline inbox:`, href: `/reception/${id}` });
    if (to.mobile) await sendAndKeep(agencyId, { userId: to.id }, to.mobile, `${e.urgent ? "Urgent enquiry" : "Enquiry"} for you from ${e.name || (e.phone ? displayPhone(e.phone) : "someone new")}: "${e.message.length > 200 ? `${e.message.slice(0, 200)}…` : e.message}" It's in your Teamline inbox.`);
  }
  return moved.count > 0;
}

/** Texts a reply and closes the enquiry. Pressed twice, it sends once. */
export async function textReply(agencyId: string, id: string, body: string): Promise<SmsResult> {
  const e = await prisma.enquiry.findFirst({ where: { id, agencyId } });
  if (!e) return { sent: false, reason: "That enquiry isn't there any more" };
  const phone = toE164(e.phone);
  if (!phone) return { sent: false, reason: "There's no number to text" };
  if (await stoppedTextsAt(agencyId, phone)) return { sent: false, reason: "They've texted STOP" };
  const now = new Date();
  const claimed = await prisma.enquiry.updateMany({ where: { id, agencyId, status: { not: "DONE" } }, data: { status: "DONE", doneAt: now, nextAt: null, reply: body, repliedAt: now } });
  if (!claimed.count) return { sent: false, reason: "Someone has already dealt with it" };
  // Their applicant record may hold another number: reply to the one they used.
  const applicant = e.applicantId ? await prisma.applicant.findFirst({ where: { id: e.applicantId, agencyId }, select: { phone: true } }) : null;
  const r = applicant && toE164(applicant.phone) === phone ? await textApplicant(agencyId, e.applicantId!, body, undefined, undefined, "reception") : await sendAndKeep(agencyId, {}, phone, body, undefined, "reception");
  if (!r.sent) await prisma.enquiry.updateMany({ where: { id, repliedAt: now }, data: { status: e.status, doneAt: null, reply: null, repliedAt: null } });
  else await closeInbox(agencyId, enquiryKey(id));
  return r;
}
