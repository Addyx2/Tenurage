"use server";

import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readEvent } from "@/lib/month";
import { londonDay } from "@/lib/time";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds an appointment, or saves changes to one when the form has its id. */
export async function saveEventAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const agencyId = user.agencyId;
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const fail = (error: string): FormState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
  const read = readEvent(values);
  if ("error" in read) return fail(read.error);
  const find = { propertyId: values.propertyId || null, partnerId: values.partnerId || null, userId: values.userId || null };
  // Only this agency's own.
  const [property, partner, member] = await Promise.all([
    find.propertyId ? prisma.property.findFirst({ where: { id: find.propertyId, agencyId }, select: { id: true } }) : null,
    find.partnerId ? prisma.partner.findFirst({ where: { id: find.partnerId, agencyId }, select: { id: true } }) : null,
    find.userId ? prisma.user.findFirst({ where: { id: find.userId, agencyId }, select: { id: true } }) : null,
  ]);
  if ((find.propertyId && !property) || (find.partnerId && !partner) || (find.userId && !member)) return fail("Something you chose isn't there any more. Choose again.");
  const id = values.recordId ?? "";
  if (id && !(await prisma.calendarEvent.findFirst({ where: { id, agencyId }, select: { id: true } }))) return fail("That appointment isn't there any more.");
  const data = { ...read.data, ...find };
  const event = id ? await prisma.calendarEvent.update({ where: { id }, data }) : await prisma.calendarEvent.create({ data: { agencyId, createdById: user.id, ...data } });
  await recordAudit(user, { action: id ? "event.update" : "event.create", summary: `${id ? "Changed" : "Added"} an appointment in the Calendar`, targetType: "event", targetId: event.id });
  redirect(`/calendar?day=${londonDay(event.startAt)}`);
}

export async function deleteEventAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const event = await prisma.calendarEvent.findFirst({ where: { id: String(form.get("eventId") ?? ""), agencyId: user.agencyId } });
  if (!event) redirect("/calendar");
  await prisma.calendarEvent.deleteMany({ where: { id: event.id } });
  await recordAudit(user, { action: "event.delete", summary: "Deleted an appointment from the Calendar", targetType: "event", targetId: event.id });
  redirect(`/calendar?day=${londonDay(event.startAt)}`);
}
