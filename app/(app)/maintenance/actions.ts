"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { street } from "@/components/PropertyCard";
import { recordAudit } from "@/lib/audit";
import { requireUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { toE164 } from "@/lib/integrations/phone";
import { isUrgency, urgencyOf } from "@/lib/maintenance/rules";
import { poundsLabel, toPence } from "@/lib/pounds";
import { londonTime } from "@/lib/time";
import { closeInbox, repairKey, sendToInbox, withdrawInbox } from "@/lib/teamline/inbox";

const repairSchema = z.object({
  propertyId: z.string().min(1, "Choose the property"),
  title: z.string().min(1, "Say what's wrong").max(120, "Keep the title under 120 characters"),
  details: z.string().max(4000).default(""),
  urgency: z.string().refine(isUrgency, "Choose how urgent it is"),
  reporterName: z.string().max(120).default(""),
  reporterPhone: z.string().max(30).refine((p) => !p || !!toE164(p), "That phone number doesn't look right, e.g. 07700 900123").default(""),
  reporterEmail: z.string().max(120).refine((e) => !e || z.string().email().safeParse(e).success, "That email address doesn't look right").default(""),
});

const byName = (u: SessionUser) => `${u.firstName} ${u.lastName}`;
const note = (user: SessionUser, repairId: string, body: string) => prisma.repairNote.create({ data: { repairId, body: body.slice(0, 2000), byName: byName(user) } });

/** Logs a repair, or saves changes to one when the form has its id. */
export async function saveRepairAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const parsed = repairSchema.safeParse(values);
  if (!parsed.success) return failed(prev, values, parsed.error.issues[0]?.message ?? "Check the details");
  const { reporterPhone, reporterEmail, ...d } = parsed.data;
  const property = await prisma.property.findFirst({ where: { id: d.propertyId, agencyId: user.agencyId }, select: { address: true } });
  if (!property) return failed(prev, values, "That property isn't there any more.");
  const data = { ...d, reporterPhone: reporterPhone ? toE164(reporterPhone) : null, reporterEmail: reporterEmail || null };
  const id = values.recordId;
  if (id) {
    const before = await prisma.repair.findFirst({ where: { id, agencyId: user.agencyId } });
    if (!before) return failed(prev, values, "That repair isn't there any more.");
    await prisma.repair.update({ where: { id }, data });
    if (before.urgency !== data.urgency) await note(user, id, `Changed from ${urgencyOf(before.urgency).label.toLowerCase()} to ${urgencyOf(data.urgency).label.toLowerCase()}.`);
    await recordAudit(user, { action: "repair.update", summary: `Changed a repair at ${property.address}`, targetType: "repair", targetId: id });
    redirect(`/maintenance/${id}`);
  }
  const enquiry = values.enquiryId ? await prisma.enquiry.findFirst({ where: { id: values.enquiryId, agencyId: user.agencyId }, select: { id: true } }) : null;
  const repair = await prisma.repair.create({ data: { ...data, agencyId: user.agencyId, enquiryId: enquiry?.id, createdById: user.id } });
  await note(user, repair.id, enquiry ? "Logged from Reception." : "Logged.");
  await recordAudit(user, { action: "repair.create", summary: `Logged a repair at ${property.address}`, targetType: "repair", targetId: repair.id });
  redirect(`/maintenance/${repair.id}`);
}

function back(id: string, error?: string): never {
  revalidatePath("/maintenance");
  redirect(`/maintenance/${id}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

const openRepair = async (user: SessionUser, form: FormData) => {
  const id = String(form.get("repairId") ?? "");
  const repair = await prisma.repair.findFirst({ where: { id, agencyId: user.agencyId, status: "OPEN" }, include: { property: { select: { address: true } } } });
  if (!repair) back(id, "That repair is already closed.");
  return repair;
};

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Who does the work, and when they visit. What changed goes in the history. */
export async function arrangeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await openRepair(user, form);
  const v = formValues(form);
  const [partner, assignee] = await Promise.all([
    v.partnerId ? prisma.partner.findFirst({ where: { id: v.partnerId, agencyId: user.agencyId } }) : null,
    v.assigneeId ? prisma.user.findFirst({ where: { id: v.assigneeId, agencyId: user.agencyId } }) : null,
  ]);
  if ((v.partnerId && !partner) || (v.assigneeId && !assignee)) back(r.id, "Choose who's doing it again.");
  if (v.time && !v.date) back(r.id, "Choose a day for the visit.");
  const visitAt = v.date ? londonTime(v.date, v.time || "09:00") : null;
  if (v.date && !visitAt) back(r.id, "Choose a real day and time for the visit.");
  const changes = [
    (partner?.id ?? null) !== r.partnerId ? (partner ? `Given to ${partner.name}.` : "Taken off the contractor.") : null,
    (assignee?.id ?? null) !== r.assigneeId ? (assignee ? `${assignee.firstName} ${assignee.lastName} is looking after it.` : "Nobody in the office has it now.") : null,
    visitAt?.getTime() !== r.visitAt?.getTime() ? (visitAt ? `Visit booked for ${when.format(visitAt)}.` : "Visit date taken off.") : null,
  ].filter(Boolean);
  if (changes.length) {
    await prisma.repair.update({ where: { id: r.id }, data: { partnerId: partner?.id ?? null, assigneeId: assignee?.id ?? null, visitAt } });
    await note(user, r.id, changes.join(" "));
    if (assignee && assignee.id !== r.assigneeId) await sendToInbox(user.agencyId, { from: "office", kind: "repair", title: `${r.title} at ${street(r.property.address)}`, body: visitAt ? `Visit booked for ${when.format(visitAt)}.` : "Yours to look after.", href: `/maintenance/${r.id}`, urgent: r.urgency === "EMERGENCY", userId: assignee.id, sentById: user.id, repairId: r.id });
    else if (!assignee && r.assigneeId) await withdrawInbox(user.agencyId, repairKey(r.id));
    await recordAudit(user, { action: "repair.arrange", summary: `${street(r.property.address)}: ${changes.join(" ")}`, targetType: "repair", targetId: r.id });
  }
  back(r.id);
}

export async function addNoteAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("repairId") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (body && (await prisma.repair.count({ where: { id, agencyId: user.agencyId } }))) await note(user, id, body);
  back(id);
}

/** Closes a repair: fixed, with what it cost, or not needed, with why. */
export async function closeRepairAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await openRepair(user, form);
  const v = formValues(form);
  const fixed = v.outcome !== "CANCELLED";
  const costPence = fixed && v.cost ? toPence(v.cost) : null;
  if (fixed && v.cost && costPence === null) back(r.id, "Enter the cost as an amount, e.g. 85 or 85.50.");
  if (!fixed && !v.body) back(r.id, "Say why it isn't needed.");
  const { count } = await prisma.repair.updateMany({ where: { id: r.id, status: "OPEN" }, data: { status: fixed ? "DONE" : "CANCELLED", doneAt: new Date(), costPence } });
  if (count) {
    await closeInbox(user.agencyId, repairKey(r.id), user.id);
    await note(user, r.id, [fixed ? "Fixed." : "Not needed.", costPence !== null ? `Cost ${poundsLabel(costPence)}.` : null, v.body || null].filter(Boolean).join(" "));
    await recordAudit(user, { action: "repair.close", summary: `${fixed ? "Finished" : "Closed"} a repair at ${r.property.address}`, targetType: "repair", targetId: r.id });
  }
  back(r.id);
}

export async function reopenRepairAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("repairId") ?? "");
  const { count } = await prisma.repair.updateMany({ where: { id, agencyId: user.agencyId, status: { not: "OPEN" } }, data: { status: "OPEN", doneAt: null, visitAt: null, costPence: null } });
  if (count) {
    await note(user, id, "Opened again.");
    await recordAudit(user, { action: "repair.reopen", summary: "Opened a repair again", targetType: "repair", targetId: id });
  }
  back(id);
}
