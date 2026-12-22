import { createHash } from "node:crypto";

import { Prisma } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { cancelUpload, eraseWalkthroughFiles, finishUpload, readFile, startUpload } from "@/lib/files/store";

import type { Fit } from "./align";
import { apart, MAX_ROOMS, newPlan, planShots, softwareCamera, type Plan } from "./rules";

// Taking a room's photos. There is no way in for a photo that already exists:
// a photo has to answer the shot the server asked for, in order, from a phone
// pointing the right way, and its fingerprint (SHA-256) is sent the moment
// it's taken. The photo follows, and only counts if it matches. A browser can
// still be made to lie by someone who sets out to, so this is strong evidence,
// not proof: the README says what it can't rule out.

type Person = Pick<SessionUser, "id" | "agencyId" | "email">;
type No = { ok: false; error: string };
const no = (error: string): No => ({ ok: false, error });

/** A room takes about three minutes. */
const ROOM_MS = 45 * 60_000;
/** How far off the shot a photo may be: the browser aims closer than this. */
const MOST_OFF = 12;
const MAX_CLOSE_UPS = 60;
/** The camera makes pictures well under this. */
const MAX_PHOTO = 4 * 1024 * 1024;

const openRoom = (user: Person, roomId: string) => prisma.walkthroughRoom.findFirst({ where: { id: roomId, walkthrough: { agencyId: user.agencyId, status: "OPEN" } }, include: { walkthrough: { select: { id: true, propertyId: true, property: { select: { address: true } } } }, photos: { select: { id: true, shot: true, matchedAt: true, fileId: true } } } });

/** Starts a room, or starts it again: the photos from before are deleted. */
export async function startRoom(user: Person, walkthroughId: string, input: { name: string; roomId?: string }): Promise<{ ok: true; roomId: string; plan: Plan } | No> {
  const name = input.name.trim().slice(0, 60);
  if (!name) return no("Name the room first.");
  const w = await prisma.walkthrough.findFirst({ where: { id: walkthroughId, agencyId: user.agencyId, status: "OPEN" }, include: { rooms: { select: { id: true, position: true } } } });
  if (!w) return no("This walkthrough is locked, or isn't there any more.");
  const plan = newPlan();
  const fresh = { name, plan: { ...plan }, startedAt: new Date(), doneAt: null };
  if (input.roomId) {
    const room = await openRoom(user, input.roomId);
    if (!room || room.walkthrough.id !== walkthroughId) return no("That room isn't there any more.");
    const old = room.photos.filter((p) => p.shot >= 0);
    await prisma.$transaction([
      prisma.walkthroughPhoto.deleteMany({ where: { id: { in: old.map((p) => p.id) } } }),
      prisma.walkthroughRoom.update({ where: { id: room.id }, data: { ...fresh, fit: Prisma.DbNull, corners: [], doors: [] } }),
    ]);
    await eraseWalkthroughFiles(user.agencyId, old.map((p) => p.fileId));
    if (old.length) await recordAudit(user, { action: "walkthrough.retake", summary: `Took ${name} again at ${room.walkthrough.property.address}`, targetType: "walkthrough", targetId: walkthroughId });
    return { ok: true, roomId: room.id, plan };
  }
  if (w.rooms.length >= MAX_ROOMS) return no(`A walkthrough can have up to ${MAX_ROOMS} rooms.`);
  const room = await prisma.walkthroughRoom.create({ data: { ...fresh, walkthroughId, position: Math.max(-1, ...w.rooms.map((r) => r.position)) + 1 } });
  return { ok: true, roomId: room.id, plan };
}

export interface Claim {
  roomId: string;
  /** Which of the plan's shots, or -1 for a close-up. */
  shot: number;
  yaw: number;
  pitch: number;
  roll: number;
  width: number;
  height: number;
  size: number;
  sha256: string;
  takenAt: Date;
  lat?: number;
  lng?: number;
  accuracy?: number;
  camera: string;
}

/** A photo has just been taken. Records its fingerprint and says where to send it. */
export async function claimPhoto(user: Person, c: Claim): Promise<{ ok: true; photoId: string; upload: { id: string; path: string; type: string; token: string | null } } | No> {
  const room = await openRoom(user, c.roomId);
  if (!room) return no("This walkthrough is locked, or the room isn't there any more.");
  if (softwareCamera(c.camera)) return no("That's a software camera. Walkthroughs only take photos from the phone's own camera.");
  if (c.size > MAX_PHOTO) return no("That photo is too big to be from Tenurage's camera.");
  const closeUp = c.shot === -1;
  if (closeUp) {
    if (room.photos.filter((p) => p.shot === -1).length >= MAX_CLOSE_UPS) return no(`A room can have up to ${MAX_CLOSE_UPS} close-ups.`);
  } else {
    if (room.doneAt) return no("This room is finished. Take it again to replace it.");
    if (Date.now() - room.startedAt.getTime() > ROOM_MS) return no("This room was started too long ago. Start it again.");
    const wanted = planShots(room.plan as unknown as Plan)[c.shot];
    if (!wanted) return no("That isn't one of this room's photos.");
    if (c.shot > 0 && !room.photos.some((p) => p.shot === c.shot - 1)) return no("Photos have to be taken in order.");
    if (apart(c, wanted) > MOST_OFF) return no("The phone wasn't pointing the right way.");
  }
  // Sent again after the connection dropped: the new one replaces what never arrived.
  const before = closeUp ? undefined : room.photos.find((p) => p.shot === c.shot);
  if (before?.matchedAt) return no("That photo has already been taken.");
  const started = await startUpload(user.agencyId, { name: `${room.name} ${closeUp ? "close-up" : c.shot + 1}.jpg`, type: "image/jpeg", size: c.size, userId: user.id, source: "walkthrough", propertyId: room.walkthrough.propertyId });
  if (!started.ok) return no(started.error);
  if (before) {
    await prisma.walkthroughPhoto.delete({ where: { id: before.id } });
    await cancelUpload(user, before.fileId);
  }
  const { size: _size, ...facts } = c;
  const photo = await prisma.walkthroughPhoto.create({ data: { ...facts, camera: c.camera.slice(0, 120), fileId: started.id } });
  return { ok: true, photoId: photo.id, upload: { id: started.id, path: started.path, type: started.type, token: started.token } };
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const fingerprint = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The photo has been sent. It only counts if it's the one that was taken. */
export async function matchPhoto(user: Person, photoId: string) {
  const photo = await prisma.walkthroughPhoto.findFirst({ where: { id: photoId, matchedAt: null, room: { walkthrough: { agencyId: user.agencyId, status: "OPEN" } } } });
  if (!photo) return no("That photo isn't expected.");
  const done = await finishUpload(user, photo.fileId);
  if (!done.ok) return done;
  const read = await readFile(user.agencyId, photo.fileId);
  if (!read || !isJpeg(read.bytes) || fingerprint(read.bytes) !== photo.sha256) {
    await prisma.walkthroughPhoto.delete({ where: { id: photo.id } });
    await eraseWalkthroughFiles(user.agencyId, [photo.fileId]);
    console.warn(JSON.stringify({ event: "walkthrough_photo_mismatch", photoId, agencyId: user.agencyId }));
    return no("The photo that arrived isn't the one that was taken, so it wasn't kept. Take it again.");
  }
  await prisma.walkthroughPhoto.update({ where: { id: photo.id }, data: { matchedAt: new Date() } });
  return done;
}

/** Every photo is in: the room is done, with how they join up. */
export async function finishRoom(user: Person, roomId: string, fit: Fit): Promise<{ ok: true } | No> {
  const room = await openRoom(user, roomId);
  if (!room) return no("This walkthrough is locked, or the room isn't there any more.");
  const wanted = planShots(room.plan as unknown as Plan).length;
  const got = room.photos.filter((p) => p.shot >= 0 && p.matchedAt);
  if (got.length !== wanted) return no(`${wanted - got.length} of the room's photos haven't arrived yet.`);
  const photos = Object.fromEntries(got.flatMap((p) => (fit.photos[p.id] ? [[p.id, fit.photos[p.id]!]] : [])));
  await prisma.walkthroughRoom.update({ where: { id: roomId }, data: { doneAt: new Date(), fit: { fov: fit.fov, photos } } });
  await recordAudit(user, { action: "walkthrough.room", summary: `Photographed ${room.name} at ${room.walkthrough.property.address}`, targetType: "walkthrough", targetId: room.walkthrough.id });
  return { ok: true };
}
