import type { InboxItem, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { KIND_LABEL, TEAMLINE, nameOf, type Kind } from "@/lib/reception/triage";

// Teamline's inbox: things a person has to handle. Reception, Swarmp, Swarmp
// Push and colleagues all put them in through sendToInbox. An item is for one
// person, or for whoever's free. Taking, passing on and finishing one, which
// also moves the enquiry it's about, is in lib/teamline/handle.ts.

export const INBOX_SOURCE = { reception: "Reception", swarmp: "Swarmp", push: "Swarmp Push", office: "Office" } as const;
export type InboxSource = keyof typeof INBOX_SOURCE;
export const INBOX_KIND = { enquiry: "Enquiry", viewing: "Viewing", repair: "Repair", offer: "Offer", task: "To do" } as const;
export type InboxKind = keyof typeof INBOX_KIND;

export const enquiryKey = (id: string) => `enquiry:${id}`;
export const repairKey = (id: string) => `repair:${id}`;

export interface NewInboxItem {
  from: InboxSource;
  kind: InboxKind;
  title: string;
  body?: string;
  /** A page in Tenurage, "/calendar/abc". Anything else is left out. */
  href?: string;
  urgent?: boolean;
  /** Who it's for. Null is whoever's free; left out, whoever already has it keeps it. */
  userId?: string | null;
  /** Who in the office sent it, when a person did. */
  sentById?: string;
  /** The record it's about: erasing that erases the item. */
  enquiryId?: string;
  repairId?: string;
  applicantId?: string;
  /** Sending the same key again updates the item, and opens it if it was done. */
  key?: string;
  /** The caller tells the person itself, so don't email them. */
  quiet?: boolean;
}

const inApp = (href: string | undefined) => (href && /^\/(?![/\\])[^\s\\]*$/.test(href) ? href : null);

/** Puts something in the inbox. Null when the person or record isn't this agency's. */
export async function sendToInbox(agencyId: string, i: NewInboxItem): Promise<InboxItem | null> {
  const [to, enquiry, repair, applicant] = await Promise.all([
    i.userId ? prisma.user.findFirst({ where: { id: i.userId, agencyId, deactivatedAt: null } }) : null,
    i.enquiryId ? prisma.enquiry.count({ where: { id: i.enquiryId, agencyId } }) : 1,
    i.repairId ? prisma.repair.count({ where: { id: i.repairId, agencyId } }) : 1,
    i.applicantId ? prisma.applicant.count({ where: { id: i.applicantId, agencyId } }) : 1,
  ]);
  if ((i.userId && !to) || !enquiry || !repair || !applicant) return null;

  const key = i.key ?? (i.enquiryId ? enquiryKey(i.enquiryId) : i.repairId ? repairKey(i.repairId) : crypto.randomUUID());
  const now = new Date();
  const data = {
    source: i.from,
    sentById: i.sentById || null,
    kind: i.kind,
    title: i.title.trim().slice(0, 160) || INBOX_KIND[i.kind],
    body: (i.body ?? "").trim().slice(0, 2000),
    href: inApp(i.href),
    urgent: i.urgent ?? false,
    enquiryId: i.enquiryId ?? null,
    repairId: i.repairId ?? null,
    applicantId: i.applicantId ?? null,
  };
  // Something you give yourself isn't news to you.
  const readAt = to && to.id === i.sentById ? now : null;
  const where = { agencyId_key: { agencyId, key } };
  const before = await prisma.inboxItem.findUnique({ where });
  const holder = i.userId === undefined ? (before?.userId ?? null) : (to?.id ?? null);
  const arrived = !before || !!before.doneAt || before.userId !== holder;
  const item = await prisma.inboxItem.upsert({
    where,
    create: { agencyId, key, userId: holder, readAt, sentAt: now, ...data },
    update: { ...data, userId: holder, doneAt: null, doneById: null, ...(arrived ? { readAt, sentAt: now } : {}) },
  });
  if (arrived && !i.quiet && to && to.id !== i.sentById) await tellByEmail(to.email, item);
  return item;
}

export const tellByEmail = (email: string, item: { title: string; body: string; urgent: boolean }) =>
  sendEmail({ to: email, subject: `${item.urgent ? "Urgent: " : ""}${item.title}`, text: `There's something for you in Tenurage:\n\n${item.title}${item.body ? `\n${item.body}` : ""}\n\nIt's in your ${TEAMLINE} inbox:`, href: "/teamline/inbox" });

/** An enquiry handed to Teamline. What they wrote is read from the enquiry, so it's always the latest. */
export const sendEnquiryToInbox = (e: { id: string; agencyId: string; name: string; phone: string | null; email: string | null; kind: string; urgent: boolean; pickReason: string; applicantId: string | null }, userId: string | null, sentById?: string) =>
  sendToInbox(e.agencyId, {
    from: "reception",
    kind: "enquiry",
    title: `${nameOf(e)}: ${(KIND_LABEL[e.kind as Kind] ?? KIND_LABEL.other).toLowerCase()}`,
    body: e.pickReason,
    href: `/reception/${e.id}`,
    urgent: e.urgent,
    userId,
    sentById,
    enquiryId: e.id,
    applicantId: e.applicantId ?? undefined,
    quiet: true,
  });

/** What it was about has been dealt with elsewhere. */
export async function closeInbox(agencyId: string, key: string, byUserId?: string): Promise<void> {
  await prisma.inboxItem.updateMany({ where: { agencyId, key, doneAt: null }, data: { doneAt: new Date(), doneById: byUserId ?? null } });
}

/** It isn't Teamline's to handle any more, for instance when Swarmp has taken the enquiry back. */
export async function withdrawInbox(agencyId: string, key: string): Promise<void> {
  await prisma.inboxItem.deleteMany({ where: { agencyId, key, doneAt: null } });
}

/** Something new happened on an open item: it shows as new again. */
export async function renewInbox(agencyId: string, key: string): Promise<void> {
  await prisma.inboxItem.updateMany({ where: { agencyId, key, doneAt: null }, data: { readAt: null, sentAt: new Date() } });
}

export type InboxView = "mine" | "free" | "all" | "done";

const include = {
  user: { select: { id: true, firstName: true, lastName: true } },
  doneBy: { select: { firstName: true, lastName: true } },
  enquiry: { select: { message: true, phone: true, property: { select: { address: true } } } },
  repair: { select: { property: { select: { address: true } } } },
} satisfies Prisma.InboxItemInclude;
export type InboxRow = Prisma.InboxItemGetPayload<{ include: typeof include }>;

/** What's in the inbox: this person's, nobody's yet, everyone's, or what's done. Urgent first, then the longest waiting. */
export function inboxFor(user: { id: string; agencyId: string }, view: InboxView = "mine"): Promise<InboxRow[]> {
  const who = view === "mine" ? { userId: user.id } : view === "free" ? { userId: null } : {};
  return prisma.inboxItem.findMany({
    where: { agencyId: user.agencyId, ...who, doneAt: view === "done" ? { not: null } : null },
    include,
    orderBy: view === "done" ? [{ doneAt: "desc" }] : [{ urgent: "desc" }, { sentAt: "asc" }],
    take: view === "done" ? 60 : 200,
  });
}

/** Open items: this person's, how many of those are new to them, and nobody's yet. */
export async function inboxCounts(user: { id: string; agencyId: string }) {
  const open = { agencyId: user.agencyId, doneAt: null };
  const [mine, fresh, free] = await Promise.all([
    prisma.inboxItem.count({ where: { ...open, userId: user.id } }),
    prisma.inboxItem.count({ where: { ...open, userId: user.id, readAt: null } }),
    prisma.inboxItem.count({ where: { ...open, userId: null } }),
  ]);
  return { mine, fresh, free };
}

export async function markInboxRead(user: { id: string; agencyId: string }, ids: string[]): Promise<void> {
  await prisma.inboxItem.updateMany({ where: { agencyId: user.agencyId, userId: user.id, id: { in: ids.slice(0, 200) }, readAt: null }, data: { readAt: new Date() } });
}
