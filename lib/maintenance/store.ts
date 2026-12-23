import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { poundsLabel, toPence } from "@/lib/pounds";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { closeInbox, repairKey, sendToInbox, withdrawInbox } from "@/lib/teamline/inbox";
import { londonTime } from "@/lib/time";

import { isUrgency, urgencyOf } from "./rules";

// Everything done to a repair, whether someone pressed a button in
// Maintenance or approved it for Swarmp. What changed goes in its history.

type Values = Record<string, string>;

const repairSchema = z.object({
  propertyId: z.string().min(1, "Choose the property"),
  assetId: z.string().max(64).default(""),
  title: z.string().min(1, "Say what's wrong").max(120, "Keep the title under 120 characters"),
  details: z.string().max(4000).default(""),
  urgency: z.string().refine(isUrgency, "Choose how urgent it is"),
  reporterName: z.string().max(120).default(""),
  reporterPhone: z.string().max(30).refine((p) => !p || !!toE164(p), "That phone number doesn't look right, e.g. 07700 900123").default(""),
  reporterEmail: z.string().max(120).refine((e) => !e || z.string().email().safeParse(e).success, "That email address doesn't look right").default(""),
});

const street = (address: string) => address.split(",")[0]!.trim();
const note = (by: Actor, repairId: string, body: string) => prisma.repairNote.create({ data: { repairId, body: body.slice(0, 2000), byName: `${by.firstName} ${by.lastName}`.trim() } });
const CLOSED = "That repair is already closed.";
const openRepair = (by: Actor, id: string) => prisma.repair.findFirst({ where: { id, agencyId: by.agencyId, status: "OPEN" }, include: { property: { select: { address: true } } } });

/** Logs a repair, or saves changes to one when the values have its recordId. */
export async function saveRepair(by: Actor, values: Values): Promise<Saved> {
  const parsed = repairSchema.safeParse(values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  const { reporterPhone, reporterEmail, assetId, ...d } = parsed.data;
  const property = await prisma.property.findFirst({ where: { id: d.propertyId, agencyId: by.agencyId }, select: { address: true } });
  if (!property) return wrong("That property isn't there any more.");
  const asset = assetId ? await prisma.asset.findFirst({ where: { id: assetId, propertyId: d.propertyId, agencyId: by.agencyId }, select: { id: true, name: true } }) : null;
  if (assetId && !asset) return wrong("That item isn't in this property's Assets. Choose it again.");
  const data = { ...d, assetId: asset?.id ?? null, reporterPhone: reporterPhone ? toE164(reporterPhone) : null, reporterEmail: reporterEmail || null };
  const id = values.recordId;
  if (id) {
    const before = await prisma.repair.findFirst({ where: { id, agencyId: by.agencyId } });
    if (!before) return wrong("That repair isn't there any more.");
    await prisma.repair.update({ where: { id }, data });
    if (before.urgency !== data.urgency) await note(by, id, `Changed from ${urgencyOf(before.urgency).label.toLowerCase()} to ${urgencyOf(data.urgency).label.toLowerCase()}.`);
    if (before.assetId !== data.assetId) await note(by, id, asset ? `It's the ${asset.name}.` : "Taken off the item in Assets.");
    await recordAudit(by, { action: "repair.update", summary: `Changed a repair at ${property.address}`, targetType: "repair", targetId: id });
    return { ok: true, id };
  }
  const enquiry = values.enquiryId ? await prisma.enquiry.findFirst({ where: { id: values.enquiryId, agencyId: by.agencyId }, select: { id: true } }) : null;
  const repair = await prisma.repair.create({ data: { ...data, agencyId: by.agencyId, enquiryId: enquiry?.id, createdById: by.id } });
  await note(by, repair.id, enquiry ? "Logged from Reception." : "Logged.");
  await recordAudit(by, { action: "repair.create", summary: `Logged a repair at ${property.address}`, targetType: "repair", targetId: repair.id });
  return { ok: true, id: repair.id };
}

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Who does the work, and when they visit: all three as they should be now, blank for nobody or no date. */
export async function arrangeRepair(by: Actor, id: string, v: Values): Promise<Saved> {
  const r = await openRepair(by, id);
  if (!r) return wrong(CLOSED);
  const [partner, assignee] = await Promise.all([
    v.partnerId ? prisma.partner.findFirst({ where: { id: v.partnerId, agencyId: by.agencyId } }) : null,
    v.assigneeId ? prisma.user.findFirst({ where: { id: v.assigneeId, agencyId: by.agencyId } }) : null,
  ]);
  if ((v.partnerId && !partner) || (v.assigneeId && !assignee)) return wrong("Choose who's doing it again.");
  if (v.time && !v.date) return wrong("Choose a day for the visit.");
  const visitAt = v.date ? londonTime(v.date, v.time || "09:00") : null;
  if (v.date && !visitAt) return wrong("Choose a real day and time for the visit.");
  const changes = [
    (partner?.id ?? null) !== r.partnerId ? (partner ? `Given to ${partner.name}.` : "Taken off the contractor.") : null,
    (assignee?.id ?? null) !== r.assigneeId ? (assignee ? `${assignee.firstName} ${assignee.lastName} is looking after it.` : "Nobody in the office has it now.") : null,
    visitAt?.getTime() !== r.visitAt?.getTime() ? (visitAt ? `Visit booked for ${when.format(visitAt)}.` : "Visit date taken off.") : null,
  ].filter(Boolean);
  if (changes.length) {
    await prisma.repair.update({ where: { id: r.id }, data: { partnerId: partner?.id ?? null, assigneeId: assignee?.id ?? null, visitAt } });
    await note(by, r.id, changes.join(" "));
    if (assignee && assignee.id !== r.assigneeId) await sendToInbox(by.agencyId, { from: by.id ? "office" : "swarmp", kind: "repair", title: `${r.title} at ${street(r.property.address)}`, body: visitAt ? `Visit booked for ${when.format(visitAt)}.` : "Yours to look after.", href: `/maintenance/${r.id}`, urgent: r.urgency === "EMERGENCY", userId: assignee.id, sentById: by.id ?? undefined, repairId: r.id });
    else if (!assignee && r.assigneeId) await withdrawInbox(by.agencyId, repairKey(r.id));
    await recordAudit(by, { action: "repair.arrange", summary: `${street(r.property.address)}: ${changes.join(" ")}`, targetType: "repair", targetId: r.id });
  }
  return { ok: true, id: r.id };
}

export async function addRepairNote(by: Actor, id: string, body: string): Promise<Saved> {
  if (!body) return wrong("Write the note first.");
  if (!(await prisma.repair.count({ where: { id, agencyId: by.agencyId } }))) return wrong("That repair isn't there any more.");
  await note(by, id, body);
  return { ok: true, id };
}

/** Closes a repair: fixed, with what it cost, or not needed, with why. */
export async function closeRepair(by: Actor, id: string, v: Values): Promise<Saved> {
  const r = await openRepair(by, id);
  if (!r) return wrong(CLOSED);
  const fixed = v.outcome !== "CANCELLED";
  const costPence = fixed && v.cost ? toPence(v.cost) : null;
  if (fixed && v.cost && costPence === null) return wrong("Enter the cost as an amount, e.g. 85 or 85.50.");
  if (!fixed && !v.body) return wrong("Say why it isn't needed.");
  const { count } = await prisma.repair.updateMany({ where: { id: r.id, status: "OPEN" }, data: { status: fixed ? "DONE" : "CANCELLED", doneAt: new Date(), costPence } });
  if (!count) return wrong(CLOSED);
  await closeInbox(by.agencyId, repairKey(r.id), by.id ?? undefined);
  await note(by, r.id, [fixed ? "Fixed." : "Not needed.", costPence !== null ? `Cost ${poundsLabel(costPence)}.` : null, v.body || null].filter(Boolean).join(" "));
  await recordAudit(by, { action: "repair.close", summary: `${fixed ? "Finished" : "Closed"} a repair at ${r.property.address}`, targetType: "repair", targetId: r.id });
  return { ok: true, id: r.id };
}

export async function reopenRepair(by: Actor, id: string): Promise<Saved> {
  const { count } = await prisma.repair.updateMany({ where: { id, agencyId: by.agencyId, status: { not: "OPEN" } }, data: { status: "OPEN", doneAt: null, visitAt: null, costPence: null } });
  if (!count) return wrong("That repair is already open.");
  await note(by, id, "Opened again.");
  await recordAudit(by, { action: "repair.reopen", summary: "Opened a repair again", targetType: "repair", targetId: id });
  return { ok: true, id };
}
