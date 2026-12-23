import { createHash } from "node:crypto";

import { prisma } from "@/lib/db";
import { readFile } from "@/lib/files/store";

import { fingerprint } from "./capture";

// Locking a walkthrough writes down one fingerprint for everything in it: each
// photo's own fingerprint, where and when it was taken, the rooms, the items
// and their prices. Worked out again later, it only matches if nothing has
// changed. It's kept on the walkthrough and in the audit trail.

/** The same thing always gives the same text, whatever order its fields come back in. */
export const plain = (v: unknown): string => {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(plain).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${plain(x)}`).join(",")}}`;
  return JSON.stringify(v ?? null);
};

export async function sealOf(id: string): Promise<string> {
  const w = await prisma.walkthrough.findUniqueOrThrow({
    where: { id },
    select: {
      id: true, agencyId: true, propertyId: true, kind: true, byName: true, lat: true, lng: true, createdAt: true, lockedAt: true, lockedBy: true,
      rooms: {
        orderBy: { id: "asc" },
        select: { id: true, name: true, position: true, plan: true, startedAt: true, doneAt: true, fit: true, corners: true, cameraHeight: true, ceiling: true, doors: true, photos: { orderBy: { id: "asc" }, omit: { roomId: true } } },
      },
      // What it is in Assets is decided later, and isn't part of what was recorded.
      items: { orderBy: { id: "asc" }, omit: { updatedAt: true, assetId: true, notAsset: true } },
    },
  });
  return createHash("sha256").update(`tenurage-walkthrough-1\n${plain(w)}`).digest("hex");
}

export interface SealCheck {
  ok: boolean;
  /** Photos that are missing or have changed. */
  photos: number;
  records: boolean;
}
/** Works everything out again, down to the photos themselves. */
export async function checkSeal(agencyId: string, id: string): Promise<SealCheck | null> {
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId, status: "LOCKED" }, include: { rooms: { select: { photos: { select: { fileId: true, sha256: true } } } } } });
  if (!w) return null;
  const locked = await prisma.auditEvent.findFirst({ where: { agencyId, action: "walkthrough.lock", targetId: id }, orderBy: { createdAt: "asc" } });
  const written = (locked?.metadata as { seal?: string } | null)?.seal;
  const records = (await sealOf(id)) === w.seal && (written === undefined || written === w.seal);
  const all = w.rooms.flatMap((r) => r.photos);
  let changed = 0;
  for (let i = 0; i < all.length; i += 12) {
    const same = await Promise.all(all.slice(i, i + 12).map(async (p) => { const f = await readFile(agencyId, p.fileId).catch(() => null); return !!f && fingerprint(f.bytes) === p.sha256; }));
    changed += same.filter((x) => !x).length;
  }
  return { ok: records && changed === 0, photos: changed, records };
}
