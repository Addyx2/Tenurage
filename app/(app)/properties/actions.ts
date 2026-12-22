"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { noRoomBack } from "@/lib/plans/usage";
import { openSlots, saveMedia, saveProperty } from "@/lib/properties";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a property, or saves changes to one when the form has its id. */
export async function savePropertyAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].map(([k, v]) => [k, String(v)]));
  const r = await saveProperty(user, values);
  if (!r.ok) return { error: r.error, values, attempt: (prev.attempt ?? 0) + 1 };
  redirect(`/properties/${r.id}`);
}

export async function setPropertyStatusAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("propertyId") ?? "");
  const status = String(form.get("status") ?? "");
  if (!["AVAILABLE", "UNDER_OFFER", "LET_AGREED", "SOLD", "LET", "WITHDRAWN"].includes(status)) return;
  const no = await noRoomBack(user.agencyId, id, status);
  if (no) redirect(`/properties/${id}?error=${encodeURIComponent(no)}`);
  if (await setPropertyStatus(user.agencyId, id, status)) await recordAudit(user, { action: "property.status", summary: `Marked a property ${status.toLowerCase().replace("_", " ")}`, targetType: "property", targetId: id });
  revalidatePath("/properties", "layout");
  revalidatePath("/listings");
}

/** Opens viewing slots: `count` back to back from a start time, `length` minutes each. */
export async function addSlotsAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const propertyId = String(form.get("propertyId") ?? "");
  const count = Math.min(12, Math.max(1, Number(form.get("count")) || 1));
  const length = Math.min(120, Math.max(10, Number(form.get("length")) || 20));
  const r = await openSlots(user.agencyId, propertyId, String(form.get("date") ?? ""), String(form.get("time") ?? ""), count, length);
  if (!r.ok) redirect(`/properties/${propertyId}?error=${encodeURIComponent(r.error)}`);
  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?slots=${r.opened}`);
}

export async function removeSlotAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("viewingId") ?? "");
  const v = await prisma.viewing.findFirst({ where: { id, agencyId: user.agencyId, status: "OPEN" } });
  if (v) await prisma.viewing.delete({ where: { id } });
  revalidatePath(`/properties/${v?.propertyId ?? ""}`);
}

export async function savePropertyMediaAction(propertyId: string, photoLines: string, video: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const r = await saveMedia(user, String(propertyId), String(photoLines), String(video));
  if (!r.ok) return { error: r.error };
  revalidatePath(`/properties/${r.id}`);
  revalidatePath("/listings");
  return {};
}
