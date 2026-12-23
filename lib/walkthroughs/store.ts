import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { noteCondition } from "@/lib/assets/walkthroughs";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { eraseWalkthroughFiles } from "@/lib/files/store";
import { isFileHref } from "@/lib/files/types";
import { toPence } from "@/lib/pounds";

import { closed, inOrder, type Door, type Point } from "./geometry";
import type { FoundPrice } from "./prices";
import { isCategory, isKind, kindLabel, planShots, type Plan } from "./rules";
import { sealOf } from "./seal";

export type Person = Pick<SessionUser, "id" | "agencyId" | "email" | "firstName" | "lastName" | "role">;
type Saved = { ok: true; id: string } | { ok: false; error: string };
const no = (error: string) => ({ ok: false as const, error });
const LOCKED = "This walkthrough is locked, so it can't be changed.";

/** The middle of a postcode, from the free postcodes.io, or null if it can't be had. */
export async function postcodePlace(postcode: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const r = await fetch(`${process.env.POSTCODES_URL || "https://api.postcodes.io"}/postcodes/${encodeURIComponent(postcode.replace(/\s+/g, ""))}`, { signal: AbortSignal.timeout(4000) });
    const { result } = (await r.json()) as { result?: { latitude: number | null; longitude: number | null } };
    return typeof result?.latitude === "number" && typeof result.longitude === "number" ? { lat: result.latitude, lng: result.longitude } : null;
  } catch {
    return null;
  }
}

export async function createWalkthrough(user: Person, v: Record<string, string>): Promise<Saved> {
  if (!isKind(v.kind)) return no("Choose what it's for.");
  const property = await prisma.property.findFirst({ where: { id: v.propertyId ?? "", agencyId: user.agencyId } });
  if (!property) return no("Choose a property.");
  const place = await postcodePlace(property.postcode);
  const w = await prisma.walkthrough.create({ data: { agencyId: user.agencyId, propertyId: property.id, kind: v.kind, createdById: user.id, byName: `${user.firstName} ${user.lastName}`, ...place } });
  await recordAudit(user, { action: "walkthrough.start", summary: `Started a ${kindLabel(w.kind).toLowerCase()} of ${property.address}`, targetType: "walkthrough", targetId: w.id });
  return { ok: true, id: w.id };
}

const open = (user: Person, id: string) => prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId, status: "OPEN" }, include: { property: { select: { address: true } }, rooms: { include: { photos: { select: { id: true, shot: true, matchedAt: true, fileId: true } } } }, items: true } });

/** The room's shape and doorways, from the taps on its photos. */
export async function saveShape(user: Person, roomId: string, input: { corners: Point[]; cameraHeight: number; ceiling: number; doors: Door[] }): Promise<Saved> {
  const room = await prisma.walkthroughRoom.findFirst({ where: { id: roomId, walkthrough: { agencyId: user.agencyId } }, include: { walkthrough: { select: { status: true, rooms: { select: { id: true } } } } } });
  if (!room) return no("That room isn't there any more.");
  if (room.walkthrough.status !== "OPEN") return no(LOCKED);
  if (input.corners.length && !closed(input.corners)) return no("The corners need to go all the way round the room. Mark at least three, with one behind you.");
  if (input.ceiling <= input.cameraHeight) return no("The ceiling has to be above the phone.");
  const others = new Set(room.walkthrough.rooms.map((r) => r.id).filter((id) => id !== roomId));
  const doors = input.doors.filter((d, i, all) => others.has(d.to) && all.findIndex((x) => x.to === d.to) === i);
  await prisma.walkthroughRoom.update({ where: { id: roomId }, data: { corners: inOrder(input.corners), cameraHeight: input.cameraHeight, ceiling: input.ceiling, doors: doors as unknown as Prisma.InputJsonValue } });
  return { ok: true, id: room.walkthroughId };
}

export async function deleteRoom(user: Person, roomId: string): Promise<Saved> {
  const room = await prisma.walkthroughRoom.findFirst({ where: { id: roomId, walkthrough: { agencyId: user.agencyId } }, include: { photos: { select: { fileId: true } }, walkthrough: { select: { status: true, property: { select: { address: true } } } } } });
  if (!room) return no("That room isn't there any more.");
  if (room.walkthrough.status !== "OPEN") return no(LOCKED);
  await prisma.walkthroughRoom.delete({ where: { id: roomId } });
  await eraseWalkthroughFiles(user.agencyId, room.photos.map((p) => p.fileId));
  await recordAudit(user, { action: "walkthrough.room_delete", summary: `Deleted ${room.name} from the walkthrough of ${room.walkthrough.property.address}`, targetType: "walkthrough", targetId: room.walkthroughId });
  return { ok: true, id: room.walkthroughId };
}

/** Adds an item, or changes one when it has an id. Saving one Swarmp suggested says it's right. */
export async function saveItem(user: Person, walkthroughId: string, v: Record<string, string>): Promise<Saved> {
  const w = await open(user, walkthroughId);
  if (!w) return no(LOCKED);
  const room = w.rooms.find((r) => r.id === v.roomId);
  if (!room) return no("Choose a room.");
  const name = (v.name ?? "").trim().slice(0, 120);
  if (!name) return no("Give the item a name.");
  const quantity = Number(v.quantity || 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) return no("How many should be a whole number from 1 to 500.");
  const old = v.itemId ? w.items.find((i) => i.id === v.itemId) : null;
  if (v.itemId && !old) return no("That item isn't there any more.");
  const photoId = v.photoId ? (w.rooms.flatMap((r) => r.photos).find((p) => p.id === v.photoId)?.id ?? null) : (old?.photoId ?? null);
  const data = { roomId: room.id, name, category: isCategory(v.category) ? v.category : "other", brand: (v.brand ?? "").trim().slice(0, 80), model: (v.model ?? "").trim().slice(0, 80), condition: (v.condition ?? "").trim().slice(0, 300), quantity, status: "CONFIRMED", photoId };
  const item = old ? await prisma.walkthroughItem.update({ where: { id: old.id }, data }) : await prisma.walkthroughItem.create({ data: { ...data, walkthroughId } });
  return { ok: true, id: item.id };
}

export async function confirmItems(user: Person, walkthroughId: string, itemId?: string): Promise<Saved> {
  const { count } = await prisma.walkthroughItem.updateMany({ where: { id: itemId, status: "SUGGESTED", walkthroughId, walkthrough: { agencyId: user.agencyId, status: "OPEN" } }, data: { status: "CONFIRMED" } });
  return count ? { ok: true, id: walkthroughId } : no("There was nothing left to confirm.");
}

const openItem = (user: Person, itemId: string) => prisma.walkthroughItem.findFirst({ where: { id: itemId, walkthrough: { agencyId: user.agencyId, status: "OPEN" } } });

export async function deleteItem(user: Person, itemId: string): Promise<Saved> {
  const item = await openItem(user, itemId);
  if (!item) return no(LOCKED);
  await prisma.walkthroughItem.delete({ where: { id: itemId } });
  return { ok: true, id: item.walkthroughId };
}

/** A price Tenurage saw for itself: from a shop's page or Google Shopping. */
export async function setFoundPrice(user: Person, itemId: string, p: FoundPrice): Promise<Saved> {
  const item = await openItem(user, itemId);
  if (!item) return no(LOCKED);
  await prisma.walkthroughItem.update({ where: { id: itemId }, data: { pricePence: p.pence, priceSource: p.source, priceUrl: p.url, priceTitle: p.title.slice(0, 300), priceShop: p.shop.slice(0, 120), priceCheckedAt: new Date(p.at) } });
  return { ok: true, id: item.walkthroughId };
}

/** A price someone typed, with the receipt from Docs if there is one. Blank takes the price off. */
export async function setTypedPrice(user: Person, itemId: string, v: { price: string; receipt: string }): Promise<Saved> {
  const item = await openItem(user, itemId);
  if (!item) return no(LOCKED);
  const typed = v.price.trim();
  const pence = typed ? toPence(typed) : null;
  if (typed && !pence) return no("Enter the price in pounds, such as 349.99.");
  const receipt = pence && isFileHref(v.receipt) && (await prisma.file.findFirst({ where: { id: v.receipt.split("/").pop(), agencyId: user.agencyId, status: "READY" } })) ? v.receipt : null;
  await prisma.walkthroughItem.update({ where: { id: itemId }, data: { pricePence: pence, priceSource: pence ? (receipt ? "receipt" : "typed") : null, priceUrl: receipt, priceTitle: null, priceShop: null, priceCheckedAt: null } });
  return { ok: true, id: item.walkthroughId };
}

/** Finishes it for good. */
export async function lockWalkthrough(user: Person, id: string): Promise<Saved> {
  const w = await open(user, id);
  if (!w) return no("It's locked already.");
  if (!w.rooms.length) return no("Photograph at least one room first.");
  const short = w.rooms.find((r) => !r.doneAt || r.photos.filter((p) => p.shot >= 0 && p.matchedAt).length !== planShots(r.plan as unknown as Plan).length);
  if (short) return no(`${short.name} isn't finished. Take the rest of its photos, or delete it.`);
  const waiting = w.items.filter((i) => i.status === "SUGGESTED").length;
  if (waiting) return no(`${waiting === 1 ? "1 item Swarmp named needs" : `${waiting} items Swarmp named need`} someone to confirm or remove ${waiting === 1 ? "it" : "them"} first.`);
  const lost = w.rooms.flatMap((r) => r.photos).filter((p) => !p.matchedAt);
  if (lost.length) {
    // Close-ups that never arrived aren't part of the record.
    await prisma.walkthroughPhoto.deleteMany({ where: { id: { in: lost.map((p) => p.id) } } });
    await eraseWalkthroughFiles(user.agencyId, lost.map((p) => p.fileId));
  }
  // Closed to changes before it's worked out, so nothing slips in between.
  const { count } = await prisma.walkthrough.updateMany({ where: { id, status: "OPEN" }, data: { status: "LOCKED", lockedAt: new Date(), lockedBy: `${user.firstName} ${user.lastName}` } });
  if (!count) return no("It's locked already.");
  const seal = await sealOf(id);
  await prisma.walkthrough.update({ where: { id }, data: { seal } });
  await recordAudit(user, { action: "walkthrough.lock", summary: `Locked the ${kindLabel(w.kind).toLowerCase()} of ${w.property.address}`, targetType: "walkthrough", targetId: id, metadata: { seal } });
  // The record is finished either way; this only tells Assets about it.
  await noteCondition(user, id).catch((error) => console.error("assets: couldn't note a walkthrough", id, error));
  return { ok: true, id };
}

/** Locked ones are evidence, so only an admin can delete them. */
export async function deleteWalkthrough(user: Person, id: string): Promise<Saved> {
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { address: true } }, rooms: { select: { photos: { select: { fileId: true } } } } } });
  if (!w) return no("It isn't there any more.");
  if (w.status === "LOCKED" && user.role !== "ADMIN") return no("Only an admin can delete a locked walkthrough.");
  await prisma.walkthrough.delete({ where: { id } });
  await eraseWalkthroughFiles(user.agencyId, w.rooms.flatMap((r) => r.photos.map((p) => p.fileId)));
  await recordAudit(user, { action: "walkthrough.delete", summary: `Deleted the ${kindLabel(w.kind).toLowerCase()} of ${w.property.address}`, targetType: "walkthrough", targetId: id, metadata: { seal: w.seal } });
  return { ok: true, id };
}

/** Turns a tour's public link on or off. A new link each time, so an old one stays off. */
export async function shareTour(user: Person, id: string, on: boolean): Promise<Saved> {
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: { select: { address: true } } } });
  if (!w) return no("It isn't there any more.");
  if (on && w.kind !== "tour") return no("Only tours can be shared. A move-in check or asset record shows what someone owns.");
  if (on && w.status !== "LOCKED") return no("Lock the tour before you share it.");
  await prisma.walkthrough.update({ where: { id }, data: { shareToken: on ? randomBytes(18).toString("base64url") : null } });
  await recordAudit(user, { action: on ? "walkthrough.share" : "walkthrough.unshare", summary: `${on ? "Shared" : "Stopped sharing"} the tour of ${w.property.address}`, targetType: "walkthrough", targetId: id });
  return { ok: true, id };
}

/** A tour, for anyone with its link: the rooms, and nothing else about the property or what's in it. */
export const sharedTour = (token: string) =>
  token.length < 20 ? null : prisma.walkthrough.findFirst({ where: { shareToken: token, kind: "tour", status: "LOCKED" }, include: { agency: { select: { name: true, phone: true } }, property: { select: { address: true } }, rooms: { orderBy: { position: "asc" }, include: { photos: { where: { shot: { gte: 0 }, matchedAt: { not: null } }, orderBy: { shot: "asc" } } } } } });
