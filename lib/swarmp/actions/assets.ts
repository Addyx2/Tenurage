import type { Tool } from "@/lib/ai";
import { coverStatus, isContents, lasts, needs, OWNERS, sums, worthNow } from "@/lib/assets/rules";
import { assetGone, assetHref, plainAsset, priceLabel, saveAsset } from "@/lib/assets/store";
import { dayLabel } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { poundsLabel } from "@/lib/pounds";
import { date, id, int, list, oneOf, optional, shape, str } from "@/lib/schema";
import { londonDay } from "@/lib/time";
import { CATEGORIES } from "@/lib/walkthroughs/rules";

import { asValues, details, done, over, refused, type Change, type OfficeCtx } from "../action";
import { addressOf, at } from "./common";

const pounds = (pence: number | null) => (pence === null ? null : pence / 100);
const categories = Object.keys(CATEGORIES) as [string, ...string[]];
const owners = Object.keys(OWNERS) as [string, ...string[]];
const facts = {
  room: optional(str("The room it's in", 60)), brand: optional(str("Its make", 80)), model: optional(str("Its model", 80)), serial: optional(str("Its serial number", 80)),
  condition: optional(str("Its condition", 300)), quantity: optional(int("How many the same", 1, 500)), belongsTo: optional(oneOf(owners, "Whose it is. landlord unless told")),
  boughtOn: optional(date("When it was bought or fitted")), warrantyUntil: optional(date("When its guarantee ends")), serviceDueOn: optional(date("When its next service is due")),
  details: optional(str("Anything else worth knowing about it", 2000)),
};
const find = (ctx: OfficeCtx, assetId: unknown) => prisma.asset.findFirst({ where: { id: String(assetId), agencyId: ctx.agencyId, status: { not: "GONE" } }, include: { property: { select: { address: true } } } });

export const assetReads: Record<string, Tool<OfficeCtx>> = {
  assets: {
    description: "What's recorded at a property: each thing with its make, price new and where that came from, what it's worth now, dates and anything that needs seeing to; the totals; and the contents sum on the landlord's insurance beside the contents recorded. Worth now is worked out from the price new, its age and how long one lasts, the way deposit schemes do. Never give a price or worth that isn't here, say what insurance someone should buy, or say what a property itself is worth. 'suggested' things haven't been checked by anyone.",
    input: shape({ propertyId: id("Property id") }),
    run: async ({ propertyId }, ctx) => {
      const p = await prisma.property.findFirst({ where: { id: String(propertyId), agencyId: ctx.agencyId }, include: { cover: true, assets: { where: { status: { not: "GONE" } }, orderBy: [{ room: "asc" }, { name: "asc" }], take: 300 } } });
      if (!p) return { error: "Not found" };
      const today = londonDay();
      const all = p.assets.map(plainAsset);
      const here = all.filter((a) => a.status === "HERE");
      const total = (l: typeof here) => { const s = sums(l, today); return { things: s.count, replacePounds: s.replace / 100, checkedPounds: s.checked / 100, withoutPrice: s.unpriced, worthNowPounds: s.worth / 100, withoutWorth: l.length - s.valued }; };
      const contents = here.filter(isContents);
      return {
        address: p.address, page: `/properties/${p.id}/assets`,
        totals: { everything: total(here), landlordsContents: total(contents), fixedToTheBuilding: total(here.filter((a) => a.fixed)) },
        insurance: p.cover ? { insurer: p.cover.insurer, contentsPounds: pounds(p.cover.contentsPence), buildingsPounds: pounds(p.cover.buildingsPence), renews: day(p.cover.renewsOn), compared: coverStatus(p.cover.contentsPence, sums(contents, today), poundsLabel).label } : null,
        assets: all.map((a) => ({ assetId: a.id, name: a.name, room: a.room, quantity: a.quantity, make: [a.brand, a.model].filter(Boolean).join(" "), condition: a.condition, belongsTo: a.belongsTo, fixed: a.fixed, bought: a.boughtOn, priceNewPounds: pounds(a.pricePence), priceFrom: priceLabel(a), worthNowPounds: pounds(worthNow(a, today).pence), needs: needs(a, today).map((n) => n.label), ...(a.status === "SUGGESTED" ? { suggested: true } : {}) })),
      };
    },
  },
  asset: {
    description: "One thing in Assets in full: serial number, guarantee, what's known about it, safety notices that may be for it, its repairs and its history.",
    input: shape({ assetId: id("Asset id") }),
    run: async ({ assetId }, ctx) => {
      const row = await prisma.asset.findFirst({ where: { id: String(assetId), agencyId: ctx.agencyId }, include: { property: { select: { address: true } }, notes: { orderBy: { createdAt: "desc" }, take: 40 }, repairs: { orderBy: { createdAt: "desc" }, take: 20 } } });
      if (!row) return { error: "Not found" };
      const a = plainAsset(row);
      const [life, worth] = [lasts(a), worthNow(a, londonDay())];
      return {
        name: a.name, address: a.property.address, propertyId: a.propertyId, room: a.room, status: a.status, gone: a.goneOn, make: a.brand, model: a.model, serial: a.serial, condition: a.condition, quantity: a.quantity, belongsTo: a.belongsTo, fixed: a.fixed, details: a.details,
        bought: a.boughtOn, guaranteeEnds: a.warrantyUntil, nextService: a.serviceDueOn, lasts: life && `${life.years} years (${life.from})`,
        priceNewPounds: pounds(a.pricePence), priceFrom: priceLabel(a), priceShop: a.priceShop, priceSeen: at(a.priceCheckedAt), worthNowPounds: pounds(worth.pence), ...(worth.pence === null ? { worthNeeds: worth.needs } : {}),
        safetyNotices: a.recalls, repairs: a.repairs.map((r) => ({ repairId: r.id, title: r.title, status: r.status, costPounds: pounds(r.costPence), logged: at(r.createdAt) })),
        history: a.notes.map((n) => `${at(n.createdAt)}, ${n.byName}: ${n.body}`),
      };
    },
  },
};

export const assetChanges: Record<string, Change> = {
  add_assets: {
    description: "Record things in a property's Assets, such as from a list or an inventory someone gives you. Prices are only what the office says one costs new.",
    input: shape({ propertyId: id("Property id"), assets: list(shape({ name: str("What it is, plainly", 120), category: oneOf(categories, "What kind of thing"), ...facts, price: optional(str("What one costs new, in pounds, e.g. 349.99", 12)) }), "The things", 40) }),
    logged: true,
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      return address && `add to Assets at ${address}: ${(i.assets as Record<string, unknown>[]).map((a) => `${a.name}${details(a, ["name", "category"]) ? ` (${details(a, ["name", "category"])})` : ""}`).join(", ")}`;
    },
    run: async (i, ctx) => {
      const [saved, wrong]: string[][] = [[], []];
      for (const a of i.assets as Record<string, unknown>[]) {
        const r = await saveAsset(ctx.user, { belongsTo: "landlord", ...asValues(a), propertyId: String(i.propertyId) });
        if (r.ok) saved!.push(r.id);
        else wrong!.push(`${a.name}: ${r.error}`);
      }
      if (!saved!.length) return refused(wrong!.join(" "));
      return done(`Added ${saved!.length}.${wrong!.length ? ` Not added: ${wrong!.join(" ")}` : ""}`, String(i.propertyId), `/properties/${i.propertyId}/assets`);
    },
  },
  update_asset: {
    description: "Change what's recorded about something in Assets. Give only what changes.",
    input: shape({ assetId: id("Asset id"), name: optional(str("What it is", 120)), category: optional(oneOf(categories, "What kind of thing")), ...facts, lifeYears: optional(int("How many years one lasts", 1, 60)) }),
    logged: true,
    describe: async (i, ctx) => {
      const a = await find(ctx, i.assetId);
      return a && `change ${a.name} at ${a.property.address}: ${details(i)}`;
    },
    run: async (i, ctx) => {
      const a = await find(ctx, i.assetId);
      if (!a) return refused("That isn't in Assets any more.");
      const p = plainAsset(a);
      const now = { recordId: a.id, name: a.name, category: a.category, room: a.room, brand: a.brand, model: a.model, serial: a.serial, condition: a.condition, details: a.details, quantity: String(a.quantity), belongsTo: a.belongsTo, fixed: a.fixed ? "yes" : "no", boughtOn: p.boughtOn ?? "", warrantyUntil: p.warrantyUntil ?? "", serviceDueOn: p.serviceDueOn ?? "", lifeYears: a.lifeYears ? String(a.lifeYears) : "", link: a.link ?? "" };
      const r = await saveAsset(ctx.user, over(now, i));
      return r.ok ? done("Changed.", a.id, assetHref(a)) : refused(r.error);
    },
  },
  asset_gone: {
    description: "Mark something in Assets as no longer at the property: thrown away, replaced, sold or taken. Its record is kept.",
    input: shape({ assetId: id("Asset id"), why: str("What happened to it", 300), on: optional(date("The day it went. Today unless told")) }),
    logged: true,
    describe: async (i, ctx) => {
      const a = await find(ctx, i.assetId);
      return a && `mark ${a.name} at ${a.property.address} as gone${i.on ? ` on ${dayLabel(String(i.on))}` : ""}: "${i.why}"`;
    },
    run: async (i, ctx) => {
      const r = await assetGone(ctx.user, String(i.assetId), { on: i.on ? String(i.on) : undefined, why: String(i.why) });
      return r.ok ? done("Marked as gone.", r.id) : refused(r.error);
    },
  },
};
