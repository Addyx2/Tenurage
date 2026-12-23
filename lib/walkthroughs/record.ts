import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { addDays, londonDay } from "@/lib/time";

import { earlierRecords, openComparison, pairsOf, sideBySide } from "./compare";
import { CHANGES, checksOn, isChange, kindLabel, planShots, priceSource, sameName, type Plan } from "./rules";
import { checkSeal } from "./seal";
import { holds, type Note } from "./sign";

// What Walkthroughs holds on a tenancy, for the rest of Tenurage: Legals shows
// who has signed, and Swarmp builds a deposit scheme's report from it.

const signers = { signOffs: { orderBy: { createdAt: "asc" } } } as const;
/** How far from the day a tenancy starts a move-in check can be and still be its own. */
const NEAR_DAYS = 45;

/**
 * A tenancy's own checks, latest first. A move-in check is the tenancy's when
 * its tenants were asked to sign it, or when it was taken around the day it
 * started and wasn't signed for another tenancy.
 */
export async function recordsOf(t: { id: string; agencyId: string; propertyId: string; startOn: Date; endOn: Date | null }) {
  const all = await prisma.walkthrough.findMany({ where: { agencyId: t.agencyId, propertyId: t.propertyId, kind: { in: ["move_in", "move_out"] } }, include: signers, orderBy: { createdAt: "desc" } });
  const [start, end] = [londonDay(t.startOn), t.endOn && londonDay(t.endOn)];
  return all.filter((w) => {
    const on = londonDay(w.createdAt);
    if (w.kind === "move_out") return on >= start && (!end || on <= addDays(end, NEAR_DAYS));
    const others = w.signOffs.filter((s) => s.tenancyId);
    return others.length ? others.some((s) => s.tenancyId === t.id) : on >= addDays(start, -NEAR_DAYS) && on <= addDays(start, NEAR_DAYS);
  });
}

const roomsIn = { rooms: { where: { doneAt: { not: null } }, orderBy: { position: "asc" }, include: { photos: { where: { matchedAt: { not: null } }, orderBy: { shot: "asc" } } } } } as const;
const whole = { ...roomsIn, ...signers, items: { orderBy: { createdAt: "asc" } }, property: { select: { address: true } } } satisfies Prisma.WalkthroughInclude;
type Whole = Prisma.WalkthroughGetPayload<{ include: typeof whole }>;

/** A record as the report tells it, with its seal worked out again now. */
async function told(w: Whole) {
  const seal = w.status === "LOCKED" ? await checkSeal(w.agencyId, w.id) : null;
  return {
    id: w.id, kind: kindLabel(w.kind), takenBy: w.byName, takenAt: w.createdAt.toISOString(), lockedAt: w.lockedAt?.toISOString() ?? null, lockedBy: w.lockedBy, page: `/walkthroughs/${w.id}`,
    seal: seal && { fingerprint: w.seal, stillMatches: seal.ok },
    howTaken: checksOn(w.rooms.flatMap((r) => r.photos), w).map((c) => ({ check: c.label, result: c.ok === null ? "not known" : c.ok ? "yes" : "no", detail: c.detail })),
  };
}
const itemOf = (i: Whole["items"][number], fileOf: Map<string, string>) => ({
  condition: i.condition || null, quantity: i.quantity, make: [i.brand, i.model].filter(Boolean).join(" ") || null,
  pricePounds: i.pricePence === null ? null : i.pricePence / 100, priceFrom: priceSource(i.priceSource)?.label ?? null, priceShop: i.priceShop, priceSeen: i.priceCheckedAt && londonDay(i.priceCheckedAt),
  photoFileId: (i.photoId && fileOf.get(i.photoId)) || null,
});

/** A property's move-in check beside its move-out one: the latest of each, unless told which. There may be only one. */
export async function compareRecords(agencyId: string, propertyId: string, moveInId?: string, moveOutId?: string) {
  const outs = await prisma.walkthrough.findMany({ where: { agencyId, propertyId, kind: "move_out", status: "LOCKED", id: moveOutId }, include: whole, orderBy: { createdAt: "desc" }, take: 1 });
  const out = outs[0] ?? null;
  if (moveOutId && !out) return { error: "There's no locked move-out check with that id at this property." };
  const inId = moveInId ?? (out ? (await earlierRecords(agencyId, out))[0]?.id : undefined);
  const into = moveInId || !out || inId ? await prisma.walkthrough.findFirst({ where: { agencyId, propertyId, kind: "move_in", status: "LOCKED", id: inId }, include: whole, orderBy: { createdAt: "desc" } }) : null;
  if (moveInId && !into) return { error: "There's no locked move-in check with that id at this property." };
  if (!into && !out) return { error: "This property has no locked move-in or move-out check." };
  const pair = into && out ? await prisma.walkthroughComparison.findUnique({ where: { beforeId_afterId: { beforeId: into.id, afterId: out.id } } }) : null;
  const c = pair && (await openComparison(agencyId, pair.id));
  const photos = [into, out].flatMap((w) => w?.rooms.flatMap((r) => r.photos) ?? []);
  const fileOf = new Map(photos.map((p) => [p.id, p.fileId]));
  const at = (id: string | null, box: Prisma.JsonValue) => (id && fileOf.get(id) ? { photoFileId: fileOf.get(id)!, place: box as number[] | null } : null);

  const before = [...(into?.rooms ?? [])];
  const rooms: { name: string; was?: Whole["rooms"][number]; is?: Whole["rooms"][number]; turn: number | null }[] = (out?.rooms ?? []).map((is) => {
    const set = c && pairsOf(c).find((p) => p.after === is.id);
    const i = before.findIndex((b) => (set ? b.id === set.before : sameName(b.name, is.name)));
    return { name: is.name, was: i < 0 ? undefined : before.splice(i, 1)[0], is, turn: set?.turn ?? null };
  });
  rooms.push(...before.map((was) => ({ name: was.name, was, turn: null })));
  const files = (list: { fileId: string }[]) => list.map((p) => p.fileId);

  const written = into ? await prisma.auditEvent.findMany({ where: { agencyId, action: "walkthrough.sign", targetId: into.id }, select: { metadata: true } }) : [];
  const proofs = new Map(written.map((e) => { const m = e.metadata as { signOffId: string; proof: string }; return [m.signOffId, m.proof]; }));
  return {
    address: (into ?? out)!.property.address,
    moveIn: into && await told(into),
    moveOut: out && await told(out),
    signedMoveIn: (into?.signOffs ?? []).map((s) => ({ tenant: s.name, signedAt: s.signedAt?.toISOString() ?? null, signedAs: s.signedName, saidWasWrong: s.notes as unknown as Note[], stillMatches: s.signedAt ? holds(s, into!.seal, proofs.get(s.id)) : null })),
    rooms: rooms.map(({ name, was, is, turn }) => {
      const later = out?.items.filter((i) => i.roomId === is?.id) ?? [];
      const items = (into?.items.filter((i) => i.roomId === was?.id) ?? []).map((i) => {
        const same = later.findIndex((l) => sameName(l.name, i.name));
        return { name: i.name, atMoveIn: itemOf(i, fileOf), atMoveOut: same < 0 ? null : itemOf(later.splice(same, 1)[0]!, fileOf) };
      });
      const level = (r: Whole["rooms"][number]) => r.photos.filter((p) => { const s = planShots(r.plan as unknown as Plan)[p.shot]; return s && !s.check && s.pitch === 0 && p.shot % 3 === 0; });
      const views = was && is ? sideBySide(was, is, turn) : { before: was ? level(was) : [], after: is ? level(is) : [] };
      const mine = c?.changes.filter((x) => x.roomId === is?.id) ?? [];
      return {
        room: name,
        items: [...items, ...later.map((i) => ({ name: i.name, atMoveIn: null, atMoveOut: itemOf(i, fileOf) }))],
        changes: mine.filter((x) => x.status === "CONFIRMED").map((x) => ({ kind: isChange(x.kind) ? CHANGES[x.kind].label : x.kind, what: x.what, confirmedBy: x.byName, atMoveIn: at(x.beforePhotoId, x.beforeBox), atMoveOut: at(x.afterPhotoId, x.afterBox) })),
        unconfirmed: mine.filter((x) => x.status !== "CONFIRMED").length,
        photoFileIds: { moveIn: files(views.before), moveOut: files(views.after) },
      };
    }),
    comparisonPage: c && `/walkthroughs/compare/${c.id}`,
  };
}
