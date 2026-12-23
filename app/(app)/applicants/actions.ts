"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { saveApplicant } from "@/lib/applicants";
import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { erase } from "@/lib/directory/rights";
import { setOnListing } from "@/lib/listing-applicants";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds an applicant, or saves changes to one when the form has their id. */
export async function saveApplicantAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const r = await saveApplicant(user, values);
  if (!r.ok) return { error: r.error, values, attempt: (prev.attempt ?? 0) + 1 };
  if (values.recordId) redirect(`/applicants/${r.id}`);
  redirect(values.enquiryId ? `/reception/${values.enquiryId}` : `/listings/${encodeURIComponent(values.listingId ?? "")}/applicants`);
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

/** Puts an applicant on a listing, or takes off one the office put there, then goes back to where it was pressed. */
export async function setOnListingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const applicantId = String(form.get("applicantId") ?? "");
  const propertyId = String(form.get("propertyId") ?? "");
  const r = await setOnListing(user, propertyId, applicantId, form.get("on") === "yes");
  const back = form.get("back");
  const page = back === "applicant" ? `/applicants/${encodeURIComponent(applicantId)}` : back === "applicants" ? "/applicants" : `/listings/${encodeURIComponent(propertyId)}/applicants`;
  if (!r.ok) redirect(`${page}?error=${encodeURIComponent(r.error)}`);
  revalidatePath(page);
  redirect(page);
}

/** Erases someone who asks for it: their record, texts and invitations, and any booking they hold. */
export async function deleteApplicantAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("applicantId") ?? "");
  if (!(await erase(user, `applicant-${id}`)).ok) redirect("/applicants");
  redirect("/applicants?deleted=1");
}
