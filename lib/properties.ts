import { addMinutes } from "date-fns";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { idFromSrc } from "@/lib/files/types";
import { parsePhotoUrls, parseVideoUrl } from "@/lib/media";
import { full } from "@/lib/plans/usage";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { londonTime } from "@/lib/time";
import { propertySchema, tidyPostcode } from "@/lib/validation";

/** Adds a property, or saves changes to one when the values have its recordId. */
export async function saveProperty(by: Actor, values: Record<string, string>): Promise<Saved> {
  const parsed = propertySchema.safeParse(values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  const d = parsed.data;
  const id = values.recordId ?? "";
  if (id && !(await prisma.property.findFirst({ where: { id, agencyId: by.agencyId }, select: { id: true } }))) return wrong("That property isn't there any more.");
  const no = id ? null : await full(by.agencyId, "properties");
  if (no) return wrong(no);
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
  const property = id ? await prisma.property.update({ where: { id }, data }) : await prisma.property.create({ data: { agencyId: by.agencyId, ...data } });
  await recordAudit(by, { action: id ? "property.update" : "property.create", summary: `${id ? "Edited" : "Added"} ${property.address}`, targetType: "property", targetId: property.id });
  return { ok: true, id: property.id };
}

/** Opens viewing slots, back to back from a start time, leaving out times that overlap a slot already there. */
export async function openSlots(agencyId: string, propertyId: string, day: string, time: string, count: number, minutes: number): Promise<{ ok: true; opened: number } | { ok: false; error: string }> {
  if (!(await prisma.property.count({ where: { id: propertyId, agencyId } }))) return wrong("That property isn't there any more.");
  const start = londonTime(day, time);
  if (!start || start < new Date()) return wrong("Choose a time in the future.");
  const wanted = Array.from({ length: count }, (_, i) => ({ agencyId, propertyId, startAt: addMinutes(start, i * minutes), endAt: addMinutes(start, (i + 1) * minutes) }));
  const there = await prisma.viewing.findMany({ where: { propertyId, status: { in: ["OPEN", "BOOKED"] }, startAt: { lt: wanted.at(-1)!.endAt }, endAt: { gt: start } }, select: { startAt: true, endAt: true } });
  const slots = wanted.filter((w) => !there.some((t) => t.startAt < w.endAt && t.endAt > w.startAt));
  if (!slots.length) return wrong("There are already slots at those times.");
  await prisma.viewing.createMany({ data: slots });
  return { ok: true, opened: slots.length };
}

/** Photos (first is the cover) and a video tour: files from Docs, or https links. */
export async function saveMedia(by: Actor, propertyId: string, photoLines: string, video: string): Promise<Saved> {
  const property = await prisma.property.findFirst({ where: { id: propertyId, agencyId: by.agencyId } });
  if (!property) return wrong("That property isn't there any more.");
  const photos = parsePhotoUrls(photoLines);
  if ("error" in photos) return wrong(photos.error);
  const tour = parseVideoUrl(video);
  if ("error" in tour) return wrong(tour.error);
  // Files from Docs have to be the agency's own, and the right kind.
  const wanted = [...photos.photos.map((src) => ({ id: idFromSrc(src), kind: "photo" })), { id: idFromSrc(tour.videoUrl ?? ""), kind: "video" }].filter((w) => w.id);
  const files = await prisma.file.findMany({ where: { agencyId: by.agencyId, status: "READY", id: { in: wanted.map((w) => w.id!) } }, select: { id: true, kind: true } });
  if (wanted.some((w) => !files.some((f) => f.id === w.id && f.kind === w.kind))) return wrong("One of those files isn't in Docs any more. Reload the page and try again.");
  await prisma.property.update({ where: { id: property.id }, data: { photos: photos.photos, videoUrl: tour.videoUrl } });
  await recordAudit(by, { action: "property.media", summary: `Updated photos and video for ${property.address}`, targetType: "property", targetId: property.id });
  return { ok: true, id: property.id };
}
