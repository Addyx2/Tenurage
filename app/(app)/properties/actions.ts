"use server";

import { addMinutes } from "date-fns";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { idFromSrc } from "@/lib/files/types";
import { parsePhotoUrls, parseVideoUrl } from "@/lib/media";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { londonTime } from "@/lib/time";
import { propertySchema, tidyPostcode } from "@/lib/validation";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a property, or saves changes to one when the form has its id. */
export async function savePropertyAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = propertySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details", values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])), attempt: (prev.attempt ?? 0) + 1 };
  const d = parsed.data;
  const id = String(form.get("recordId") ?? "");
  if (id && !(await prisma.property.findFirst({ where: { id, agencyId: user.agencyId }, select: { id: true } }))) return { error: "That property isn't there any more." };
  const data = {
    market: d.market,
    address: d.address,
    postcode: tidyPostcode(d.postcode),
    kind: d.kind,
    bedrooms: d.bedrooms,
    price: d.price,
    summary: d.summary,
    features: d.features.split(/[\n,]/).map((f) => f.trim()).filter(Boolean).slice(0, 20),
  };
  const property = id ? await prisma.property.update({ where: { id }, data }) : await prisma.property.create({ data: { agencyId: user.agencyId, ...data } });
  await recordAudit(user, { action: id ? "property.update" : "property.create", summary: `${id ? "Edited" : "Added"} ${property.address}`, targetType: "property", targetId: property.id });
  redirect(`/properties/${property.id}`);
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
  const property = await prisma.property.findFirst({ where: { id: propertyId, agencyId: user.agencyId } });
  if (!property) return;
  const start = londonTime(String(form.get("date") ?? ""), String(form.get("time") ?? ""));
  const count = Math.min(12, Math.max(1, Number(form.get("count")) || 1));
  const length = Math.min(120, Math.max(10, Number(form.get("length")) || 20));
  if (!start || start < new Date()) redirect(`/properties/${propertyId}?error=${encodeURIComponent("Choose a time in the future.")}`);
  const wanted = Array.from({ length: count }, (_, i) => ({ agencyId: user.agencyId, propertyId, startAt: addMinutes(start, i * length), endAt: addMinutes(start, (i + 1) * length) }));
  // Leave out times that overlap a slot already there.
  const there = await prisma.viewing.findMany({ where: { propertyId, status: { in: ["OPEN", "BOOKED"] }, startAt: { lt: wanted.at(-1)!.endAt }, endAt: { gt: start } }, select: { startAt: true, endAt: true } });
  const slots = wanted.filter((w) => !there.some((t) => t.startAt < w.endAt && t.endAt > w.startAt));
  if (slots.length === 0) redirect(`/properties/${propertyId}?error=${encodeURIComponent("There are already slots at those times.")}`);
  await prisma.viewing.createMany({ data: slots });
  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?slots=${slots.length}`);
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
