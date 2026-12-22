"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { textApplicant } from "@/lib/linkbot/sms";
import { safeNextPath } from "@/lib/utils";
import { bookFor, cancelFor, moveFor } from "@/lib/viewings";

export async function markViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const status = String(form.get("status"));
  if (!["DONE", "NO_SHOW"].includes(status)) return;
  await prisma.viewing.updateMany({ where: { id: String(form.get("viewingId") ?? ""), agencyId: user.agencyId, status: "BOOKED" }, data: { status } });
  revalidatePath("/viewings");
}

/** Back to the page the form was on, with what happened. */
function back(form: FormData, key: "done" | "error", message: string): never {
  const path = safeNextPath(String(form.get("back") ?? "")) ?? "/viewings";
  redirect(`${path}?${key}=${encodeURIComponent(message)}#viewings`);
}

/** Texts the applicant if the box is ticked, and says whether it went. */
async function tell(user: SessionUser, form: FormData, applicantId: string, firstName: string, message: string): Promise<string> {
  if (form.get("text") !== "on") return "";
  const r = await textApplicant(user.agencyId, applicantId, `${user.agency.name}: ${message}`);
  return r.sent ? ` ${firstName} has been texted.` : ` ${firstName} wasn't texted: ${r.reason}.`;
}

export async function bookViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await bookFor(user, String(form.get("viewingId") ?? ""), String(form.get("applicantId") ?? ""));
  if (!r.ok) back(form, "error", r.error);
  if (!r.applicant) back(form, "error", "That booking has changed.");
  const told = await tell(user, form, r.applicant.id, r.applicant.firstName, `your viewing at ${r.address} is booked for ${r.when}. Reply if you can't make it.`);
  back(form, "done", `Booked ${r.applicant.firstName} ${r.applicant.lastName} for ${r.when}.${told}`);
}

export async function moveViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await moveFor(user, String(form.get("viewingId") ?? ""), String(form.get("toViewingId") ?? ""));
  if (!r.ok) back(form, "error", r.error);
  if (!r.applicant) back(form, "error", "That booking has changed.");
  const told = await tell(user, form, r.applicant.id, r.applicant.firstName, `your viewing at ${r.address} has moved to ${r.when}. Reply if you can't make it.`);
  back(form, "done", `Moved ${r.applicant.firstName} ${r.applicant.lastName} to ${r.when}.${told}`);
}

export async function cancelViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await cancelFor(user, String(form.get("viewingId") ?? ""));
  if (!r.ok) back(form, "error", r.error);
  const told = r.applicant ? await tell(user, form, r.applicant.id, r.applicant.firstName, `sorry, your viewing at ${r.address} on ${r.when} is cancelled. We'll be in touch about another time.`) : "";
  back(form, "done", `Cancelled ${r.when}. The slot is free again.${told}`);
}
