import type { Tool } from "@/lib/ai";
import { prisma } from "@/lib/db";
import { id, optional, shape } from "@/lib/schema";
import { compareRecords } from "@/lib/walkthroughs/record";
import { kindLabel } from "@/lib/walkthroughs/rules";

import type { OfficeCtx } from "../action";
import { at } from "./common";

export const walkthroughReads: Record<string, Tool<OfficeCtx>> = {
  walkthroughs: {
    description: "Walkthroughs: rooms photographed live, for tours, move-in and move-out checks and asset records. The latest, or one property's.",
    input: shape({ propertyId: optional(id("Property id")) }),
    run: async ({ propertyId }, ctx) => {
      const where = { agencyId: ctx.agencyId, ...(propertyId ? { propertyId: String(propertyId) } : {}) };
      const [total, rows] = await Promise.all([prisma.walkthrough.count({ where }), prisma.walkthrough.findMany({ where, include: { property: { select: { address: true } }, signOffs: { select: { name: true, signedAt: true } }, _count: { select: { rooms: true, items: true } } }, orderBy: { createdAt: "desc" }, take: 40 })]);
      return { total, walkthroughs: rows.map((w) => ({ walkthroughId: w.id, propertyId: w.propertyId, address: w.property.address, kind: kindLabel(w.kind), taken: at(w.createdAt), takenBy: w.byName, locked: w.status === "LOCKED", rooms: w._count.rooms, items: w._count.items, signedBy: w.signOffs.map((s) => ({ tenant: s.name, signed: at(s.signedAt) })), page: `/walkthroughs/${w.id}` })) };
    },
  },
  compare_walkthroughs: {
    description: "One property's move-in check beside its move-out one, room by room: items, prices and where each came from, the changes a person confirmed, photos from both dates (fileIds), whether each record is locked and unaltered, and who signed the move-in check. The latest of each unless told which; works with only one. 'unconfirmed' counts changes Swarmp suggested that nobody has checked: never state those as fact. The item lists were made separately, so an item on only one of them isn't proof it's missing or new; only a confirmed change is. A place is [left, top, width, height] in thousandths of the photo. Never say whether something is fair wear and tear.",
    input: shape({ propertyId: id("Property id"), moveInId: optional(id("Move-in check's walkthrough id")), moveOutId: optional(id("Move-out check's walkthrough id")) }),
    run: async ({ propertyId, moveInId, moveOutId }, ctx) => compareRecords(ctx.agencyId, String(propertyId), moveInId ? String(moveInId) : undefined, moveOutId ? String(moveOutId) : undefined),
  },
};
