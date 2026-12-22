import type { Asset, WalkthroughItem } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { dayLabel } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";
import { kindLabel, priceSource, sameName } from "@/lib/walkthroughs/rules";

import { sameThing } from "./match";
import { assetNote } from "./store";
import { usuallyFixed } from "./rules";

// Assets and Walkthroughs feed each other, and neither needs the other. What a
// walkthrough records can be brought into Assets, where its photos back it up;
// what's in Assets can be ticked off in a walkthrough. The link between them is
// kept outside a locked walkthrough's seal, so making one never breaks it.

const here = (agencyId: string, propertyId: string) => prisma.asset.findMany({ where: { agencyId, propertyId, status: "HERE" }, orderBy: { createdAt: "asc" } });
const thing = (i: WalkthroughItem & { room: { name: string } }) => ({ name: i.name, room: i.room.name, brand: i.brand, model: i.model });

/** Things walkthroughs recorded here that nobody has brought into Assets, latest first, and which asset each looks like. */
export async function waiting(agencyId: string, propertyId: string) {
  const [items, assets] = await Promise.all([
    prisma.walkthroughItem.findMany({ where: { status: "CONFIRMED", assetId: null, notAsset: false, walkthrough: { agencyId, propertyId } }, include: { room: { select: { name: true } }, walkthrough: { select: { id: true, kind: true, createdAt: true } } }, orderBy: [{ walkthrough: { createdAt: "desc" } }, { createdAt: "asc" }], take: 200 }),
    here(agencyId, propertyId),
  ]);
  const taken = await takenIn(items.map((i) => i.walkthroughId));
  return items.map((i) => {
    const used = taken.get(i.walkthroughId) ?? new Set<string>();
    const like = sameThing(thing(i), assets, used);
    if (like) taken.set(i.walkthroughId, new Set([...used, like.id]));
    return { ...i, like: like?.id ?? null, from: `${kindLabel(i.walkthrough.kind)}, ${dayLabel(londonDay(i.walkthrough.createdAt))}` };
  });
}

/** Assets each walkthrough has already: two sofas in one walkthrough are two sofas. */
async function takenIn(walkthroughIds: string[]): Promise<Map<string, Set<string>>> {
  const linked = await prisma.walkthroughItem.findMany({ where: { walkthroughId: { in: [...new Set(walkthroughIds)] }, assetId: { not: null } }, select: { walkthroughId: true, assetId: true } });
  const by = new Map<string, Set<string>>();
  for (const l of linked) by.set(l.walkthroughId, (by.get(l.walkthroughId) ?? new Set()).add(l.assetId!));
  return by;
}

const priceOf = (i: Pick<WalkthroughItem, "pricePence" | "priceSource" | "priceUrl" | "priceTitle" | "priceShop" | "priceCheckedAt">) => ({ pricePence: i.pricePence, priceSource: i.priceSource, priceUrl: i.priceUrl, priceTitle: i.priceTitle, priceShop: i.priceShop, priceCheckedAt: i.priceCheckedAt });
/** A checked price takes the place of none, or of an older checked one. */
const newerPrice = (i: WalkthroughItem, a: Asset) => i.pricePence !== null && (a.pricePence === null || (!!priceSource(a.priceSource)?.checked && !!priceSource(i.priceSource)?.checked && i.priceCheckedAt! > a.priceCheckedAt!));

/** Brings walkthrough items in: each as a new asset ("new"), as one that's there (its id), or not at all ("skip"). */
export async function bringIn(by: Actor, propertyId: string, choices: Record<string, string>): Promise<Saved & { added?: number; linked?: number }> {
  const chosen = Object.entries(choices).filter(([, c]) => c);
  const [property, rows, assets] = await Promise.all([
    prisma.property.findFirst({ where: { id: propertyId, agencyId: by.agencyId }, select: { address: true } }),
    prisma.walkthroughItem.findMany({ where: { id: { in: chosen.map(([id]) => id) }, status: "CONFIRMED", assetId: null, notAsset: false, walkthrough: { agencyId: by.agencyId, propertyId } }, include: { room: { select: { name: true } }, walkthrough: { select: { kind: true, createdAt: true } } }, orderBy: [{ walkthrough: { createdAt: "desc" } }, { createdAt: "asc" }] }),
    here(by.agencyId, propertyId),
  ]);
  if (!property || !rows.length) return wrong("There was nothing left to bring in.");
  const taken = await takenIn(rows.map((r) => r.walkthroughId));
  const added: Asset[] = [];
  let linked = 0;
  for (const i of rows) {
    const choice = choices[i.id]!;
    if (choice === "skip") {
      await prisma.walkthroughItem.updateMany({ where: { id: i.id }, data: { notAsset: true } });
      continue;
    }
    const used = taken.get(i.walkthroughId) ?? new Set<string>();
    // The same sofa in an earlier walkthrough is the one just added from this one.
    const same = choice === "new" ? sameThing(thing(i), added, used) : assets.find((a) => a.id === choice && !used.has(a.id));
    if (choice !== "new" && !same) continue;
    // Whoever gets here first has it, so pressing twice doesn't add it twice.
    const from = `the ${kindLabel(i.walkthrough.kind).toLowerCase()} on ${dayLabel(londonDay(i.walkthrough.createdAt))}`;
    if (same) {
      const { count } = await prisma.walkthroughItem.updateMany({ where: { id: i.id, assetId: null }, data: { assetId: same.id } });
      if (!count) continue;
      await prisma.asset.update({ where: { id: same.id }, data: { brand: same.brand || i.brand, model: same.model || i.model, room: same.room || i.room.name, condition: same.condition || i.condition, ...(newerPrice(i, same) ? priceOf(i) : {}) } });
      await assetNote(by, same.id, `Recorded in ${from}${i.condition ? `: ${i.condition}` : ""}.`);
      linked++;
    } else {
      const a = await prisma.$transaction(async (tx) => {
        const { count } = await tx.walkthroughItem.updateMany({ where: { id: i.id, assetId: null }, data: { notAsset: false } });
        if (!count) return null;
        const a = await tx.asset.create({ data: { agencyId: by.agencyId, propertyId, createdById: by.id, name: i.name, category: i.category, fixed: usuallyFixed(i.category), room: i.room.name, brand: i.brand, model: i.model, condition: i.condition, quantity: i.quantity, ...priceOf(i), notes: { create: { body: `Brought in from ${from}.`, byName: `${by.firstName} ${by.lastName}`.trim() } } } });
        await tx.walkthroughItem.update({ where: { id: i.id }, data: { assetId: a.id } });
        return a;
      });
      if (!a) continue;
      added.push(a);
    }
    taken.set(i.walkthroughId, new Set([...used, same?.id ?? added.at(-1)!.id]));
  }
  if (added.length || linked) await recordAudit(by, { action: "asset.bring_in", summary: `Brought ${added.length + linked} thing${added.length + linked === 1 ? "" : "s"} from walkthroughs into Assets at ${property.address}`, targetType: "property", targetId: propertyId });
  return { ok: true, id: propertyId, added: added.length, linked };
}

/** Assets at the property that a walkthrough hasn't recorded yet. */
export async function notSeenYet(agencyId: string, walkthroughId: string) {
  const w = await prisma.walkthrough.findFirst({ where: { id: walkthroughId, agencyId }, select: { propertyId: true, items: { select: { assetId: true } } } });
  if (!w) return [];
  const seen = new Set(w.items.map((i) => i.assetId));
  return (await here(agencyId, w.propertyId)).filter((a) => !seen.has(a.id));
}

/** Someone taking a walkthrough says an asset is in a room. Its condition is left for them to say, because that's what the check is for. */
export async function seenHere(by: Actor, walkthroughId: string, assetId: string, roomId: string): Promise<Saved> {
  const w = await prisma.walkthrough.findFirst({ where: { id: walkthroughId, agencyId: by.agencyId, status: "OPEN" }, include: { rooms: { where: { doneAt: { not: null } } } } });
  if (!w) return wrong("This walkthrough is locked, so it can't be changed.");
  const a = await prisma.asset.findFirst({ where: { id: assetId, propertyId: w.propertyId, status: "HERE" } });
  const room = w.rooms.find((r) => r.id === roomId);
  if (!a || !room) return wrong(a ? "Choose a room." : "That isn't in Assets any more.");
  if (await prisma.walkthroughItem.count({ where: { walkthroughId, assetId } })) return { ok: true, id: walkthroughId };
  await prisma.walkthroughItem.create({ data: { walkthroughId, roomId, assetId, status: "CONFIRMED", ...factsOf(a), name: a.name, category: a.category, quantity: a.quantity } });
  return { ok: true, id: walkthroughId };
}

/** What a walkthrough takes from an asset it recognises. Never its condition. */
export const factsOf = (a: Asset) => ({ brand: a.brand, model: a.model, ...priceOf(a) });

/** Once a walkthrough is locked, the assets it recorded have its word on how they were. */
export async function noteCondition(by: Actor, walkthroughId: string): Promise<void> {
  const items = await prisma.walkthroughItem.findMany({ where: { walkthroughId, asset: { status: "HERE" } }, include: { asset: true, room: { select: { name: true } }, walkthrough: { select: { kind: true } } } });
  for (const i of items) {
    const a = i.asset!;
    const moved = a.room && !sameName(a.room, i.room.name);
    await prisma.asset.update({ where: { id: a.id }, data: { room: i.room.name, ...(i.condition ? { condition: i.condition } : {}) } });
    await assetNote(by, a.id, `Recorded in a ${kindLabel(i.walkthrough.kind).toLowerCase()}, now locked${moved ? `, in the ${i.room.name}` : ""}${i.condition ? `: ${i.condition}` : ""}.`);
  }
}
