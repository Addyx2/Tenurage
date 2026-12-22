"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { slotLabel } from "@/lib/linkbot/campaign";
import { textApplicant } from "@/lib/linkbot/sms";
import { readEvent } from "@/lib/month";
import { londonDay } from "@/lib/time";
import { safeNextPath } from "@/lib/utils";
import { bookAt, bookSlot, cancelBooking, moveBooking } from "@/lib/viewings";

import type { FormState } from "./actions";

export async function markViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const status = String(form.get("status"));
  if (!["DONE", "NO_SHOW"].includes(status)) return;
  await prisma.viewing.updateMany({ where: { id: String(form.get("viewingId") ?? ""), agencyId: user.agencyId, status: "BOOKED" }, data: { status } });
  revalidatePath("/calendar");
  revalidatePath("/today");
}

/** Back to the page the form was on, with what happened. */
function back(form: FormData, key: "done" | "error", message: string): never {
  const path = safeNextPath(String(form.get("back") ?? "")) ?? "/calendar";
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(message)}#viewings`);
}

const viewing = (agencyId: string, id: string) => prisma.viewing.findFirst({ where: { id, agencyId }, include: { property: true, applicant: true } });

/** Texts the applicant if the box is ticked, and says whether it went. */
async function tell(user: SessionUser, form: FormData, applicantId: string, firstName: string, message: string): Promise<string> {
  if (form.get("text") !== "on") return "";
  const r = await textApplicant(user.agencyId, applicantId, `${user.agency.name}: ${message}`);
  return r.sent ? ` ${firstName} has been texted.` : ` ${firstName} wasn't texted: ${r.reason}.`;
}

/** Records a new booking, texts them if asked to, and goes back to say so. */
async function booked(user: SessionUser, form: FormData, viewingId: string, applicantId: string): Promise<never> {
  const v = await viewing(user.agencyId, viewingId);
  if (!v?.applicant) back(form, "error", "That booking has changed.");
  const when = slotLabel(v.startAt);
  await recordAudit(user, { action: "viewing.book", summary: `Booked a viewing of ${v.property.address} for ${when}`, targetType: "viewing", targetId: v.id });
  const told = await tell(user, form, applicantId, v.applicant.firstName, `your viewing at ${v.property.address} is booked for ${when}. Reply if you can't make it.`);
  back(form, "done", `Booked ${v.applicant.firstName} ${v.applicant.lastName} for ${when}.${told}`);
}

export async function bookViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const applicantId = String(form.get("applicantId") ?? "");
  const r = await bookSlot(user.agencyId, String(form.get("viewingId") ?? ""), applicantId);
  if (!r.ok) back(form, "error", r.error);
  return booked(user, form, r.viewingId, applicantId);
}

export async function moveViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await moveBooking(user.agencyId, String(form.get("viewingId") ?? ""), String(form.get("toViewingId") ?? ""));
  if (!r.ok) back(form, "error", r.error);
  const v = await viewing(user.agencyId, r.viewingId);
  if (!v?.applicant) back(form, "error", "That booking has changed.");
  const when = slotLabel(v.startAt);
  await recordAudit(user, { action: "viewing.move", summary: `Moved a viewing of ${v.property.address} to ${when}`, targetType: "viewing", targetId: v.id });
  const told = await tell(user, form, v.applicant.id, v.applicant.firstName, `your viewing at ${v.property.address} has moved to ${when}. Reply if you can't make it.`);
  back(form, "done", `Moved ${v.applicant.firstName} ${v.applicant.lastName} to ${when}.${told}`);
}

export async function cancelViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = await viewing(user.agencyId, String(form.get("viewingId") ?? ""));
  if (!v || !(await cancelBooking(user.agencyId, v.id))) back(form, "error", "That viewing isn't booked any more.");
  const when = slotLabel(v.startAt);
  await recordAudit(user, { action: "viewing.cancel", summary: `Cancelled a viewing of ${v.property.address} on ${when}`, targetType: "viewing", targetId: v.id });
  const told = v.applicant ? await tell(user, form, v.applicant.id, v.applicant.firstName, `sorry, your viewing at ${v.property.address} on ${when} is cancelled. We'll be in touch about another time.`) : "";
  back(form, "done", `Cancelled ${when}. The slot is free again.${told}`);
}

/** Books a viewing at any time from the Calendar. What was typed is kept when something needs fixing. */
export async function addViewingAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const fail = (error: string): FormState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
  const time = readEvent({ ...values, title: "Viewing", allDay: "" });
  if ("error" in time) return fail(time.error);
  const applicantId = values.applicantId ?? "";
  const r = await bookAt(user.agencyId, values.propertyId ?? "", applicantId, time.data.startAt, time.data.endAt);
  if (!r.ok) return fail(r.error);
  form.set("back", `/calendar?day=${londonDay(time.data.startAt)}`);
  return booked(user, form, r.viewingId, applicantId);
}
