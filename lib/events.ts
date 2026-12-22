import type { CalendarEvent } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { readEvent } from "@/lib/month";
import { wrong, type Actor } from "@/lib/swarmp/action";

type SavedEvent = { ok: true; id: string; event: CalendarEvent } | { ok: false; error: string };

/** Adds an appointment to the Calendar, or saves changes to one when the values have its recordId. */
export async function saveEvent(by: Actor, values: Record<string, string>): Promise<SavedEvent> {
  const { agencyId } = by;
  const read = readEvent(values);
  if ("error" in read) return wrong(read.error);
  const find = { propertyId: values.propertyId || null, partnerId: values.partnerId || null, userId: values.userId || null };
  // Only this agency's own.
  const [property, partner, member] = await Promise.all([
    find.propertyId ? prisma.property.findFirst({ where: { id: find.propertyId, agencyId }, select: { id: true } }) : null,
    find.partnerId ? prisma.partner.findFirst({ where: { id: find.partnerId, agencyId }, select: { id: true } }) : null,
    find.userId ? prisma.user.findFirst({ where: { id: find.userId, agencyId }, select: { id: true } }) : null,
  ]);
  if ((find.propertyId && !property) || (find.partnerId && !partner) || (find.userId && !member)) return wrong("Something you chose isn't there any more. Choose again.");
  const id = values.recordId ?? "";
  if (id && !(await prisma.calendarEvent.findFirst({ where: { id, agencyId }, select: { id: true } }))) return wrong("That appointment isn't there any more.");
  const data = { ...read.data, ...find };
  const event = id ? await prisma.calendarEvent.update({ where: { id }, data }) : await prisma.calendarEvent.create({ data: { agencyId, createdById: by.id, ...data } });
  await recordAudit(by, { action: id ? "event.update" : "event.create", summary: `${id ? "Changed" : "Added"} an appointment in the Calendar`, targetType: "event", targetId: event.id });
  return { ok: true, id: event.id, event };
}

export async function deleteEvent(by: Actor, id: string): Promise<SavedEvent> {
  const event = await prisma.calendarEvent.findFirst({ where: { id, agencyId: by.agencyId } });
  if (!event) return wrong("That appointment isn't there any more.");
  await prisma.calendarEvent.deleteMany({ where: { id: event.id } });
  await recordAudit(by, { action: "event.delete", summary: "Deleted an appointment from the Calendar", targetType: "event", targetId: event.id });
  return { ok: true, id, event };
}
