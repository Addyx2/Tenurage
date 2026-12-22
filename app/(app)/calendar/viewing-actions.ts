"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { textApplicant } from "@/lib/linkbot/sms";
import { readEvent } from "@/lib/month";
import { londonDay } from "@/lib/time";
import { safeNextPath } from "@/lib/utils";
import { bookAtFor, bookFor, cancelFor, moveFor, type Booking } from "@/lib/viewings";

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

/** Texts the applicant if the box is ticked, and says whether it went. */
async function tell(user: SessionUser, form: FormData, applicantId: string, firstName: string, message: string): Promise<string> {
  if (form.get("text") !== "on") return "";
  const r = await textApplicant(user.agencyId, applicantId, `${user.agency.name}: ${message}`);
  return r.sent ? ` ${firstName} has been texted.` : ` ${firstName} wasn't texted: ${r.reason}.`;
}

/** Texts them about a new booking if asked to, and goes back to say so. */
async function booked(user: SessionUser, form: FormData, r: Extract<Booking, { ok: true }>): Promise<never> {
  if (!r.applicant) back(form, "error", "That booking has changed.");
  const told = await tell(user, form, r.applicant.id, r.applicant.firstName, `your viewing at ${r.address} is booked for ${r.when}. Reply if you can't make it.`);
  back(form, "done", `Booked ${r.applicant.firstName} ${r.applicant.lastName} for ${r.when}.${told}`);
}

export async function bookViewingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const r = await bookFor(user, String(form.get("viewingId") ?? ""), String(form.get("applicantId") ?? ""));
  if (!r.ok) back(form, "error", r.error);
  return booked(user, form, r);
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

/** Books a viewing at any time from the Calendar. What was typed is kept when something needs fixing. */
export async function addViewingAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const fail = (error: string): FormState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
  const time = readEvent({ ...values, title: "Viewing", allDay: "" });
  if ("error" in time) return fail(time.error);
  const r = await bookAtFor(user, values.propertyId ?? "", values.applicantId ?? "", time.data.startAt, time.data.endAt);
  if (!r.ok) return fail(r.error);
  form.set("back", `/calendar?day=${londonDay(time.data.startAt)}`);
  return booked(user, form, r);
}
