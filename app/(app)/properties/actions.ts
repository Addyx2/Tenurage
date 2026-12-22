"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { idFromSrc } from "@/lib/files/types";
import { parsePhotoUrls, parseVideoUrl } from "@/lib/media";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { openSlots, saveProperty } from "@/lib/properties";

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
  if (await setPropertyStatus(user.agencyId, id, status)) await recordAudit(user, { action: "property.status", summary: `Marked a property ${status.toLowerCase().replace("_", " ")}`, targetType: "property", targetId: id });
  revalidatePath(`/properties/${id}`);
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

/** Photos (first is the cover) and a video tour: files from Docs, or https links. */
export async function savePropertyMediaAction(propertyId: string, photoLines: string, video: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const property = await prisma.property.findFirst({ where: { id: String(propertyId), agencyId: user.agencyId } });
  if (!property) return { error: "That property isn't there any more." };
  const photos = parsePhotoUrls(String(photoLines));
  if ("error" in photos) return photos;
  const tour = parseVideoUrl(String(video));
  if ("error" in tour) return tour;
  // Files from Docs have to be the agency's own, and the right kind.
  const wanted = [...photos.photos.map((src) => ({ id: idFromSrc(src), kind: "photo" })), { id: idFromSrc(tour.videoUrl ?? ""), kind: "video" }].filter((w) => w.id);
  const files = await prisma.file.findMany({ where: { agencyId: user.agencyId, status: "READY", id: { in: wanted.map((w) => w.id!) } }, select: { id: true, kind: true } });
  if (wanted.some((w) => !files.some((f) => f.id === w.id && f.kind === w.kind))) return { error: "One of those files isn't in Docs any more. Reload the page and try again." };
  await prisma.property.update({ where: { id: property.id }, data: { photos: photos.photos, videoUrl: tour.videoUrl } });
  await recordAudit(user, { action: "property.media", summary: `Updated photos and video for ${property.address}`, targetType: "property", targetId: property.id });
  revalidatePath(`/properties/${property.id}`);
  revalidatePath("/listings");
  return {};
}
