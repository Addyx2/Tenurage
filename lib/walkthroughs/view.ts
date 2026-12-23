import type { Prisma } from "@prisma/client";

import type { Fit } from "./align";
import { USUAL_FOV } from "./align";
import { anglesOf, throughPhoto, type Door, type Point } from "./geometry";

// A room as the 3D view needs it.

export interface ViewPhoto {
  id: string;
  src: string;
  yaw: number;
  pitch: number;
  roll: number;
  /** Width over height. */
  aspect: number;
  /** How much to brighten it. */
  light: number;
}
export interface Pin {
  id: string;
  name: string;
  yaw: number;
  pitch: number;
}
export interface ViewRoom {
  id: string;
  name: string;
  fov: number;
  corners: Point[];
  cameraHeight: number;
  ceiling: number;
  doors: Door[];
  photos: ViewPhoto[];
  pins: Pin[];
}

type Photo = Prisma.WalkthroughPhotoGetPayload<object>;
type Room = Prisma.WalkthroughRoomGetPayload<object> & { photos: Photo[] };
type Item = { id: string; name: string; roomId: string; photoId: string | null; box: Prisma.JsonValue };

export function viewRoom(room: Room, items: Item[] = [], link?: { tour: string } | { sign: string }): ViewRoom {
  const fit = room.fit as unknown as Fit | null;
  const fov = fit?.fov ?? USUAL_FOV;
  // The two looks back are for checking, and weren't lined up with the rest.
  const photos = room.photos.flatMap((p): ViewPhoto[] => {
    const at = fit?.photos[p.id];
    return at && p.shot >= 0 && p.matchedAt ? [{ id: p.id, src: `/api/walkthroughs/photos/${p.id}${link ? `?${new URLSearchParams(link)}` : ""}`, yaw: at[0], pitch: at[1], roll: p.roll, aspect: p.width / p.height, light: at[2] ?? 1 }] : [];
  });
  const pins = items.flatMap((i): Pin[] => {
    const p = i.roomId === room.id ? photos.find((x) => x.id === i.photoId) : undefined;
    const box = i.box as [number, number, number, number] | null;
    return p && box ? [{ id: i.id, name: i.name, ...anglesOf(throughPhoto(p, fov, p.aspect, (box[0] + box[2] / 2) / 1000, (box[1] + box[3] / 2) / 1000)) }] : [];
  });
  return { id: room.id, name: room.name, fov, corners: room.corners as unknown as Point[], cameraHeight: room.cameraHeight, ceiling: room.ceiling, doors: room.doors as unknown as Door[], photos, pins };
}
