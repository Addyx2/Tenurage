import type { Prisma } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { slotLabel } from "@/lib/linkbot/campaign";
import type { Actor } from "@/lib/swarmp/action";

// Bookings the office makes, moves and cancels itself, and those Swarmp makes in Reception. Taking a slot is
// atomic, as it is for Swarmp Push, so the two can't give one slot to two people.
// A cancelled booking stays in the applicant's history, and its time opens
// again as a new slot.

export type Taken = { ok: true; viewingId: string } | { ok: false; error: string };

const GONE = "That slot isn't free any more. Choose another.";

async function take(tx: Prisma.TransactionClient, agencyId: string, viewingId: string, applicantId: string, via: "office" | "linkbot" = "office"): Promise<boolean> {
  const took = await tx.viewing.updateMany({
    where: { id: viewingId, agencyId, status: "OPEN", startAt: { gt: new Date() } },
    data: { status: "BOOKED", applicantId, bookedVia: via, bookedAt: new Date(), reminderAt: null },
  });
  return took.count === 1;
}

/** Marks a booking cancelled and, if its time hasn't passed, opens that time again. False if it wasn't booked. */
async function release(tx: Prisma.TransactionClient, agencyId: string, viewingId: string): Promise<boolean> {
  const v = await tx.viewing.findFirst({ where: { id: viewingId, agencyId, status: "BOOKED" } });
  if (!v) return false;
  const gone = await tx.viewing.updateMany({ where: { id: v.id, status: "BOOKED" }, data: { status: "CANCELLED" } });
  if (gone.count === 0) return false;
  if (v.startAt > new Date()) await tx.viewing.create({ data: { agencyId, propertyId: v.propertyId, startAt: v.startAt, endAt: v.endAt } });
  return true;
}

export async function bookSlot(agencyId: string, viewingId: string, applicantId: string, via?: "office" | "linkbot"): Promise<Taken> {
  const applicant = await prisma.applicant.findFirst({ where: { id: applicantId, agencyId, status: { not: "ARCHIVED" } }, select: { id: true } });
  if (!applicant) return { ok: false, error: "Choose who's viewing." };
  const slot = await prisma.viewing.findFirst({ where: { id: viewingId, agencyId }, select: { propertyId: true } });
  if (!slot) return { ok: false, error: GONE };
  if (await prisma.viewing.findFirst({ where: { propertyId: slot.propertyId, applicantId, status: "BOOKED", startAt: { gt: new Date() } }, select: { id: true } })) return { ok: false, error: "They already have a viewing booked here. Move that one instead." };
  if (!(await take(prisma, agencyId, viewingId, applicantId, via))) return { ok: false, error: GONE };
  // Swarmp Push may have invited them too: that invitation is answered.
  await prisma.viewingInvite.updateMany({ where: { applicantId, status: "SENT", campaign: { agencyId, propertyId: slot.propertyId } }, data: { status: "BOOKED", viewingId, answeredAt: new Date() } });
  return { ok: true, viewingId };
}

export function cancelBooking(agencyId: string, viewingId: string): Promise<boolean> {
  return prisma.$transaction((tx) => release(tx, agencyId, viewingId));
}

/** Moves a booking to another free slot at the same property. Both happen, or neither does. */
export async function moveBooking(agencyId: string, viewingId: string, toViewingId: string): Promise<Taken> {
  const [from, to] = await Promise.all([
    prisma.viewing.findFirst({ where: { id: viewingId, agencyId, status: "BOOKED", applicantId: { not: null } } }),
    prisma.viewing.findFirst({ where: { id: toViewingId, agencyId, status: "OPEN" } }),
  ]);
  if (!from) return { ok: false, error: "That booking has changed. Check it and try again." };
  if (!to || to.propertyId !== from.propertyId) return { ok: false, error: GONE };
  try {
    await prisma.$transaction(async (tx) => {
      if (!(await take(tx, agencyId, to.id, from.applicantId!)) || !(await release(tx, agencyId, from.id))) throw new Error("slot taken");
    });
  } catch {
    return { ok: false, error: GONE };
  }
  return { ok: true, viewingId: to.id };
}

/** What happened to a booking, with what a text to the applicant needs. */
export type Booking = { ok: true; viewingId: string; when: string; address: string; applicant: { id: string; firstName: string; lastName: string } | null } | { ok: false; error: string };

async function booking(by: Actor, viewingId: string, action: string, summary: (address: string, when: string) => string): Promise<Booking> {
  const v = await prisma.viewing.findFirst({ where: { id: viewingId, agencyId: by.agencyId }, include: { property: { select: { address: true } }, applicant: { select: { id: true, firstName: true, lastName: true } } } });
  if (!v) return { ok: false, error: "That booking has changed." };
  const when = slotLabel(v.startAt);
  await recordAudit(by, { action, summary: summary(v.property.address, when), targetType: "viewing", targetId: v.id });
  return { ok: true, viewingId: v.id, when, address: v.property.address, applicant: v.applicant };
}

/** Books, moves and cancels for someone in the office, or for Swarmp, and keeps the audit trail. */
export async function bookFor(by: Actor, viewingId: string, applicantId: string): Promise<Booking> {
  const r = await bookSlot(by.agencyId, viewingId, applicantId);
  return r.ok ? booking(by, r.viewingId, "viewing.book", (a, w) => `Booked a viewing of ${a} for ${w}`) : r;
}

export async function moveFor(by: Actor, viewingId: string, toViewingId: string): Promise<Booking> {
  const r = await moveBooking(by.agencyId, viewingId, toViewingId);
  return r.ok ? booking(by, r.viewingId, "viewing.move", (a, w) => `Moved a viewing of ${a} to ${w}`) : r;
}

export async function cancelFor(by: Actor, viewingId: string): Promise<Booking> {
  if (!(await cancelBooking(by.agencyId, viewingId))) return { ok: false, error: "That viewing isn't booked any more." };
  return booking(by, viewingId, "viewing.cancel", (a, w) => `Cancelled a viewing of ${a} on ${w}`);
}

/** Books someone in at any time, for whoever's asking, and keeps the audit trail. */
export async function bookAtFor(by: Actor, propertyId: string, applicantId: string, startAt: Date, endAt: Date): Promise<Booking> {
  const r = await bookAt(by.agencyId, propertyId, applicantId, startAt, endAt);
  return r.ok ? booking(by, r.viewingId, "viewing.book", (a, w) => `Booked a viewing of ${a} for ${w}`) : r;
}

/** Books someone in at any time, not only an open slot. A slot already open then is used; otherwise one is made. */
export async function bookAt(agencyId: string, propertyId: string, applicantId: string, startAt: Date, endAt: Date): Promise<Taken> {
  if (startAt <= new Date()) return { ok: false, error: "Choose a time in the future." };
  if (!(await prisma.property.findFirst({ where: { id: propertyId, agencyId }, select: { id: true } }))) return { ok: false, error: "Choose the property." };
  const there = await prisma.viewing.findMany({ where: { agencyId, propertyId, status: { in: ["OPEN", "BOOKED"] }, startAt: { lt: endAt }, endAt: { gt: startAt } } });
  const same = there.find((v) => v.status === "OPEN" && v.startAt.getTime() === startAt.getTime());
  if (same) return bookSlot(agencyId, same.id, applicantId);
  if (there.some((v) => v.status === "BOOKED")) return { ok: false, error: "Someone is already viewing it then." };
  if (there.length) return { ok: false, error: "That overlaps a slot already open there. Use the slot's own start time." };
  const made = await prisma.viewing.create({ data: { agencyId, propertyId, startAt, endAt } });
  const r = await bookSlot(agencyId, made.id, applicantId);
  if (!r.ok) await prisma.viewing.deleteMany({ where: { id: made.id, status: "OPEN" } });
  return r;
}
