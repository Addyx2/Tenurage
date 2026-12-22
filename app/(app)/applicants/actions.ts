"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { stoppedTextsAt } from "@/lib/linkbot/sms";
import { applicantSchema } from "@/lib/validation";
import { cancelBooking } from "@/lib/viewings";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds an applicant, or saves changes to one when the form has their id. */
export async function saveApplicantAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = applicantSchema.safeParse(Object.fromEntries(form));
  const fail = (error: string): FormState => ({ error, values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])), attempt: (prev.attempt ?? 0) + 1 });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the details");
  const d = parsed.data;
  const phone = d.phone ? toE164(d.phone) : null;
  if (d.phone && !phone) return fail("Enter a mobile number Tenurage can text, e.g. 07700 900123");
  if (!phone && !d.email) return fail("Add a mobile or an email, so you can reach them");
  const id = String(form.get("recordId") ?? "");
  const before = id ? await prisma.applicant.findFirst({ where: { id, agencyId: user.agencyId } }) : null;
  if (id && !before) return { error: "That applicant isn't there any more." };
  // A second record with the same mobile would split their texts between two people.
  const twin = phone ? await prisma.applicant.findFirst({ where: { agencyId: user.agencyId, phone, status: { not: "ARCHIVED" }, ...(id ? { id: { not: id } } : {}) } }) : null;
  if (twin && twin.phone !== before?.phone) return fail(`${twin.firstName} ${twin.lastName} already has that mobile.`);
  const data = {
    firstName: d.firstName,
    lastName: d.lastName,
    phone,
    email: d.email || null,
    market: d.market,
    minBedrooms: d.minBedrooms,
    maxPrice: d.maxPrice,
    areas: d.areas.split(/[\n,]/).map((a) => a.trim()).filter(Boolean).slice(0, 12),
    notes: d.notes,
  };
  // STOP belongs to the number, not the record: a new number starts afresh, unless it too has opted out.
  const moved = phone !== (before?.phone ?? null);
  const optOut = moved ? { smsOptOutAt: phone ? await stoppedTextsAt(user.agencyId, phone) : null } : {};
  const applicant = before ? await prisma.applicant.update({ where: { id }, data: { ...data, ...optOut } }) : await prisma.applicant.create({ data: { agencyId: user.agencyId, ...data, ...optOut } });
  await recordAudit(user, { action: before ? "applicant.update" : "applicant.create", summary: `${before ? "Edited" : "Added"} applicant ${applicant.firstName} ${applicant.lastName}`, targetType: "applicant", targetId: applicant.id });
  // Added from an enquiry: it's theirs now, and so are the texts sent from that number before Tenurage knew them.
  const enquiryId = String(form.get("enquiryId") ?? "");
  if (enquiryId && !before) {
    await prisma.enquiry.updateMany({ where: { id: enquiryId, agencyId: user.agencyId }, data: { applicantId: applicant.id, name: `${applicant.firstName} ${applicant.lastName}` } });
    if (phone) await prisma.smsMessage.updateMany({ where: { agencyId: user.agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
    if (phone) await prisma.pushCall.updateMany({ where: { agencyId: user.agencyId, phone, applicantId: null, userId: null }, data: { applicantId: applicant.id } });
    redirect(`/reception/${enquiryId}`);
  }
  redirect(`/applicants/${applicant.id}`);
}

export async function setApplicantStatusAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("applicantId") ?? "");
  const status = String(form.get("status") ?? "");
  if (!["ACTIVE", "PAUSED", "ARCHIVED"].includes(status)) return;
  await prisma.applicant.updateMany({ where: { id, agencyId: user.agencyId }, data: { status } });
  revalidatePath(`/applicants/${id}`);
}

/** The office moves someone on to offer, or let/sold, or back to where their viewings put them. */
export async function setApplicantStageAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("applicantId") ?? "");
  const stage = String(form.get("stage") ?? "");
  if (!["OFFER", "AGREED", ""].includes(stage)) return;
  const r = await prisma.applicant.updateMany({ where: { id, agencyId: user.agencyId }, data: { offerStage: stage || null } });
  if (r.count) await recordAudit(user, { action: "applicant.stage", summary: stage ? `Moved an applicant to ${stage === "OFFER" ? "offer" : "let/sold"}` : "Moved an applicant back to their viewings stage", targetType: "applicant", targetId: id });
  revalidatePath(`/applicants/${id}`);
  revalidatePath("/applicants");
}

/** Erases someone who asks for it: their record, texts and invitations, and any booking they hold. */
export async function deleteApplicantAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("applicantId") ?? "");
  const a = await prisma.applicant.findFirst({ where: { id, agencyId: user.agencyId }, include: { viewings: { where: { status: "BOOKED" }, select: { id: true } } } });
  if (!a) redirect("/applicants");
  for (const v of a.viewings) await cancelBooking(user.agencyId, v.id);
  await prisma.$transaction([
    prisma.smsMessage.deleteMany({ where: { agencyId: user.agencyId, applicantId: id } }),
    prisma.pushCall.deleteMany({ where: { agencyId: user.agencyId, OR: [{ applicantId: id }, ...(a.phone ? [{ phone: a.phone, userId: null }] : [])] } }),
    prisma.viewingInvite.deleteMany({ where: { applicantId: id, campaign: { agencyId: user.agencyId } } }),
    prisma.viewing.updateMany({ where: { agencyId: user.agencyId, applicantId: id }, data: { feedback: null } }),
    prisma.enquiry.deleteMany({ where: { agencyId: user.agencyId, OR: [{ applicantId: id }, ...(a.phone ? [{ phone: a.phone }] : []), ...(a.email ? [{ email: { equals: a.email, mode: "insensitive" as const } }] : [])] } }),
    // An offer stays on the property's record, without who made it.
    prisma.deal.updateMany({ where: { agencyId: user.agencyId, applicantId: id }, data: { name: "Someone", phone: null, email: null, conditions: "" } }),
    prisma.auditEvent.deleteMany({ where: { agencyId: user.agencyId, targetType: "applicant", targetId: id } }),
    prisma.applicant.delete({ where: { id } }),
  ]);
  await recordAudit(user, { action: "applicant.delete", summary: "Deleted an applicant and their texts" });
  redirect("/applicants?deleted=1");
}
