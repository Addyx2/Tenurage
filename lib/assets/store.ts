import { Prisma, type Asset } from "@prisma/client";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { dayLabel } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { idFromHref, isFileHref } from "@/lib/files/types";
import { isDay } from "@/lib/month";
import { poundsLabel, toPence } from "@/lib/pounds";
import { closeInbox } from "@/lib/teamline/inbox";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";
import type { FoundPrice } from "@/lib/walkthroughs/prices";
import { isCategory, PRICE_SOURCES } from "@/lib/walkthroughs/rules";

import { checkRecalls } from "./recalls";
import { isOwner, usuallyFixed, type Found, type Recall } from "./rules";

// Everything done to an asset, whether someone pressed a button or approved it
// for Swarmp. Each change goes in its history, so what it says can be shown
// to a landlord, an insurer or a deposit scheme later.

type Values = Record<string, string>;
const GONE = "That isn't in Assets any more.";
const nameOf = (by: Actor) => `${by.firstName} ${by.lastName}`.trim();
export const assetNote = (by: Actor, assetId: string, body: string) => prisma.assetNote.create({ data: { assetId, body: body.slice(0, 2000), byName: nameOf(by) } });
export const assetHref = (a: { id: string; propertyId: string }) => `/properties/${a.propertyId}/assets/${a.id}`;

const date = (what: string) => z.string().refine((d) => !d || isDay(d), `Choose a real day for ${what}`).default("");
const text = (most: number) => z.string().max(most).default("");
const schema = z.object({
  name: z.string().min(1, "Give it a name").max(120, "Keep the name under 120 characters"),
  category: z.string().refine(isCategory, "Choose what kind of thing it is"),
  room: text(60), brand: text(80), model: text(80), serial: text(80), condition: text(300), details: text(2000),
  quantity: z.string().default("1").refine((n) => /^\d{1,3}$/.test(n) && Number(n) >= 1 && Number(n) <= 500, "How many should be a whole number from 1 to 500"),
  belongsTo: z.string().refine(isOwner, "Choose whose it is"),
  boughtOn: date("when it was bought"), warrantyUntil: date("when the guarantee ends"), serviceDueOn: date("the next service"),
  lifeYears: z.string().default("").refine((n) => !n || (/^\d{1,2}$/.test(n) && Number(n) >= 1), "How long it lasts should be a whole number of years"),
  link: z.string().max(500).default("").refine((l) => !l || isFileHref(l) || /^https:\/\/\S+$/.test(l), "The document's link should start with https://"),
});

const DATES = { boughtOn: "bought", warrantyUntil: "guarantee ends", serviceDueOn: "next service" } as const;
const WORDS = { name: "name", room: "room", brand: "make", model: "model", serial: "serial number", condition: "condition", quantity: "how many", belongsTo: "belongs to", lifeYears: "years it lasts" } as const;
/** "make: Bosch; bought: 3 Mar 2024", for the history. */
function changed(old: Asset, next: Record<string, unknown>): string {
  const said = Object.entries(WORDS).flatMap(([k, label]) => (String(old[k as keyof Asset] ?? "") === String(next[k] ?? "") ? [] : [`${label}: ${next[k] || "taken off"}`]));
  const days = Object.entries(DATES).flatMap(([k, label]) => {
    const [a, b] = [day(old[k as keyof typeof DATES]), day(next[k] as Date | null)];
    return a === b ? [] : [`${label}: ${b ? dayLabel(b) : "taken off"}`];
  });
  return [...said, ...days].join("; ");
}

const ownFile = async (agencyId: string, id: string | null | undefined, kind?: string) => !!id && !!(await prisma.file.count({ where: { id, agencyId, status: "READY", kind } }));

/** Adds an asset, or saves changes to one when the values have its recordId. Saving one Swarmp suggested says it's right. */
export async function saveAsset(by: Actor, values: Values): Promise<Saved> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  const v = parsed.data;
  if (v.boughtOn && v.boughtOn > londonDay()) return wrong("It can't have been bought in the future.");
  if (isFileHref(v.link) && !(await ownFile(by.agencyId, idFromHref(v.link)))) return wrong("That document isn't in Docs any more.");
  const old = values.recordId ? await prisma.asset.findFirst({ where: { id: values.recordId, agencyId: by.agencyId }, include: { property: { select: { address: true } } } }) : null;
  if (values.recordId && !old) return wrong(GONE);
  const life = v.lifeYears ? Number(v.lifeYears) : null;
  const data = {
    name: v.name, category: v.category, room: v.room, brand: v.brand, model: v.model, serial: v.serial, condition: v.condition, details: v.details, belongsTo: v.belongsTo,
    quantity: Number(v.quantity), link: v.link || null,
    boughtOn: toDate(v.boughtOn || null), warrantyUntil: toDate(v.warrantyUntil || null), serviceDueOn: toDate(v.serviceDueOn || null),
    lifeYears: life, lifeFrom: life === null ? "" : life === old?.lifeYears ? old.lifeFrom : nameOf(by),
    fixed: values.fixed === "yes" ? true : values.fixed === "no" ? false : old && old.category === v.category ? old.fixed : usuallyFixed(v.category),
  };
  if (old) {
    const what = changed(old, data);
    const other = data.brand !== old.brand || data.model !== old.model;
    await prisma.asset.update({ where: { id: old.id }, data: { ...data, ...(old.status === "SUGGESTED" ? { status: "HERE" } : {}) } });
    if (old.status === "SUGGESTED") await assetNote(by, old.id, "Confirmed.");
    else if (what) await assetNote(by, old.id, `Changed ${what}.`);
    await recordAudit(by, { action: "asset.update", summary: `Changed ${data.name} at ${old.property.address}`, targetType: "asset", targetId: old.id });
    if ((other || old.status === "SUGGESTED") && data.brand) await checkRecalls(by.agencyId, old.id);
    else if (!data.brand && old.brand) await prisma.asset.update({ where: { id: old.id }, data: { recalls: [], recallOpen: false, recallsAt: null } });
    return { ok: true, id: old.id };
  }
  const property = await prisma.property.findFirst({ where: { id: values.propertyId ?? "", agencyId: by.agencyId }, select: { id: true, address: true } });
  if (!property) return wrong("That property isn't there any more.");
  const typed = values.price ? toPence(values.price) : null;
  if (values.price && !typed) return wrong("Enter the price in pounds, such as 349.99.");
  const receipt = typed && isFileHref(v.link) && values.linkIs === "receipt";
  const a = await prisma.asset.create({ data: { ...data, agencyId: by.agencyId, propertyId: property.id, createdById: by.id, ...(typed ? { pricePence: typed, priceSource: receipt ? "receipt" : "typed", priceUrl: receipt ? v.link : null } : {}) } });
  await assetNote(by, a.id, `Recorded.${typed ? ` Price new ${poundsLabel(typed)}, ${receipt ? "from a receipt" : "typed in"}.` : ""}`);
  await recordAudit(by, { action: "asset.create", summary: `Recorded ${a.name} at ${property.address}`, targetType: "asset", targetId: a.id });
  if (a.brand) await checkRecalls(by.agencyId, a.id);
  return { ok: true, id: a.id };
}

/** Says what Swarmp suggested is right: one, or all of a property's. */
export async function confirmAssets(by: Actor, propertyId: string, assetId?: string): Promise<Saved> {
  const rows = await prisma.asset.findMany({ where: { id: assetId, propertyId, agencyId: by.agencyId, status: "SUGGESTED" }, select: { id: true } });
  if (!rows.length) return wrong("There was nothing left to confirm.");
  const ids = rows.map((r) => r.id);
  await prisma.asset.updateMany({ where: { id: { in: ids } }, data: { status: "HERE" } });
  await prisma.assetNote.createMany({ data: ids.map((id) => ({ assetId: id, body: "Confirmed.", byName: nameOf(by) })) });
  await recordAudit(by, { action: "asset.confirm", summary: `Confirmed ${ids.length === 1 ? "an asset" : `${ids.length} assets`} Swarmp named`, targetType: "property", targetId: propertyId });
  return { ok: true, id: propertyId };
}

/** It isn't at the property any more. Kept, with its history, for whoever asks later. */
export async function assetGone(by: Actor, id: string, v: { on?: string; why: string }): Promise<Saved> {
  const on = v.on || londonDay();
  if (!isDay(on) || on > londonDay()) return wrong("Choose the day it went, up to today.");
  if (!v.why.trim()) return wrong("Say what happened to it.");
  const a = await prisma.asset.findFirst({ where: { id, agencyId: by.agencyId, status: "HERE" }, include: { property: { select: { address: true } } } });
  if (!a) return wrong(GONE);
  await prisma.asset.update({ where: { id }, data: { status: "GONE", goneOn: toDate(on), found: Prisma.DbNull } });
  await closeInbox(by.agencyId, `recall:${id}`, by.id ?? undefined);
  await assetNote(by, id, `Gone on ${dayLabel(on)}: ${v.why.trim()}`);
  await recordAudit(by, { action: "asset.gone", summary: `Marked ${a.name} at ${a.property.address} as gone`, targetType: "asset", targetId: id });
  return { ok: true, id };
}

export async function assetBack(by: Actor, id: string): Promise<Saved> {
  const { count } = await prisma.asset.updateMany({ where: { id, agencyId: by.agencyId, status: "GONE" }, data: { status: "HERE", goneOn: null } });
  if (!count) return wrong(GONE);
  await assetNote(by, id, "Back at the property.");
  await recordAudit(by, { action: "asset.back", summary: "Put an asset back at a property", targetType: "asset", targetId: id });
  return { ok: true, id };
}

/** For mistakes. Anything Swarmp only suggested can go; a real record takes an admin. */
export async function deleteAsset(by: Actor, id: string): Promise<Saved> {
  const a = await prisma.asset.findFirst({ where: { id, agencyId: by.agencyId }, include: { property: { select: { address: true } } } });
  if (!a) return wrong(GONE);
  if (a.status !== "SUGGESTED" && by.role !== "ADMIN") return wrong("Only an admin can delete an asset. If it's not there any more, mark it as gone.");
  await prisma.asset.delete({ where: { id } });
  await closeInbox(by.agencyId, `recall:${id}`, by.id ?? undefined);
  if (a.status !== "SUGGESTED") await recordAudit(by, { action: "asset.delete", summary: `Deleted ${a.name} at ${a.property.address}`, targetType: "asset", targetId: id });
  return { ok: true, id: a.propertyId };
}

const priced = (p: FoundPrice) => ({ pricePence: p.pence, priceSource: p.source, priceUrl: p.url, priceTitle: p.title.slice(0, 300), priceShop: p.shop.slice(0, 120), priceCheckedAt: new Date(p.at) });
const priceWords = (p: FoundPrice) => `Price new ${poundsLabel(p.pence)}, seen at ${p.shop} on ${dayLabel(londonDay(new Date(p.at)))}`;

/** A price Tenurage saw for itself. */
export async function setAssetFoundPrice(by: Actor, id: string, p: FoundPrice): Promise<Saved> {
  const { count } = await prisma.asset.updateMany({ where: { id, agencyId: by.agencyId }, data: priced(p) });
  if (!count) return wrong(GONE);
  await assetNote(by, id, `${priceWords(p)}.`);
  return { ok: true, id };
}

/** A price someone typed, with the receipt from Docs if there is one. Blank takes the price off. */
export async function setAssetTypedPrice(by: Actor, id: string, v: { price: string; receipt: string }): Promise<Saved> {
  const typed = v.price.trim();
  const pence = typed ? toPence(typed) : null;
  if (typed && !pence) return wrong("Enter the price in pounds, such as 349.99.");
  const receipt = pence && isFileHref(v.receipt) && (await ownFile(by.agencyId, idFromHref(v.receipt))) ? v.receipt : null;
  const { count } = await prisma.asset.updateMany({ where: { id, agencyId: by.agencyId }, data: { pricePence: pence, priceSource: pence ? (receipt ? "receipt" : "typed") : null, priceUrl: receipt, priceTitle: null, priceShop: null, priceCheckedAt: null } });
  if (!count) return wrong(GONE);
  await assetNote(by, id, pence ? `Price new ${poundsLabel(pence)}, ${receipt ? "from a receipt" : "typed in"}.` : "Price taken off.");
  return { ok: true, id };
}

/** Uses what Swarmp found, or lets it go. A price Tenurage checked replaces an older one, but never a receipt. */
export async function settleFound(by: Actor, id: string, use: boolean): Promise<Saved> {
  const a = await prisma.asset.findFirst({ where: { id, agencyId: by.agencyId } });
  const f = a?.found as unknown as Found | null | undefined;
  if (!a || !f) return wrong("There was nothing left to decide.");
  const price = f.price && a.priceSource !== "receipt" ? f.price : null;
  const data: Prisma.AssetUpdateInput = use
    ? { ...(f.brand && { brand: f.brand }), ...(f.model && { model: f.model }), ...(f.serial && { serial: f.serial }), ...(f.details && { details: f.details }), ...(f.lifeYears && { lifeYears: f.lifeYears, lifeFrom: f.lifeFrom ?? "" }), ...(price && priced(price)) }
    : {};
  // Claimed by clearing it, so pressing twice does it once.
  const { count } = await prisma.asset.updateMany({ where: { id, updatedAt: a.updatedAt }, data: { ...(data as Prisma.AssetUpdateManyMutationInput), found: Prisma.DbNull } });
  if (!count) return wrong("It changed while you were looking. Check it again.");
  if (use) {
    const said = [f.brand && `make: ${f.brand}`, f.model && `model: ${f.model}`, f.serial && `serial number: ${f.serial}`, f.lifeYears && `lasts ${f.lifeYears} years, from ${f.lifeFrom}`, price && priceWords(price)].filter(Boolean);
    await assetNote(by, id, `Used what Swarmp found. ${said.join("; ")}`.trim());
    if (f.brand || f.model) await checkRecalls(by.agencyId, id);
  }
  return { ok: true, id };
}

/** Someone looked at a safety notice: it isn't for this one, or it's been dealt with. */
export async function clearRecall(by: Actor, id: string, url: string): Promise<Saved> {
  const a = await prisma.asset.findFirst({ where: { id, agencyId: by.agencyId } });
  const all = (a?.recalls ?? []) as unknown as Recall[];
  const r = all.find((x) => x.url === url && !x.cleared);
  if (!a || !r) return wrong("That notice has been checked already.");
  r.cleared = nameOf(by);
  const left = all.some((x) => !x.cleared);
  await prisma.asset.update({ where: { id }, data: { recalls: all as unknown as Prisma.InputJsonValue, recallOpen: left } });
  if (!left) await closeInbox(by.agencyId, `recall:${id}`, by.id ?? undefined);
  await assetNote(by, id, `Checked the notice "${r.title}": not for this one, or dealt with.`);
  await recordAudit(by, { action: "asset.recall_checked", summary: `Checked a recall for ${a.name}`, targetType: "asset", targetId: id, metadata: { url } });
  return { ok: true, id };
}

const money = (what: string) => z.string().default("").refine((s) => !s || toPence(s) !== null, `Enter the ${what} sum in pounds, such as 15000`);
const coverSchema = z.object({ insurer: text(120), policyNumber: text(80), contents: money("contents"), buildings: money("buildings"), renewsOn: date("when it renews"), link: schema.shape.link });
/** What the property's policy says. */
export async function saveCover(by: Actor, propertyId: string, values: Values): Promise<Saved> {
  const parsed = coverSchema.safeParse(values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  const v = parsed.data;
  const property = await prisma.property.findFirst({ where: { id: propertyId, agencyId: by.agencyId }, select: { address: true } });
  if (!property) return wrong("That property isn't there any more.");
  if (isFileHref(v.link) && !(await ownFile(by.agencyId, idFromHref(v.link)))) return wrong("That document isn't in Docs any more.");
  const data = { insurer: v.insurer, policyNumber: v.policyNumber, contentsPence: v.contents ? toPence(v.contents) : null, buildingsPence: v.buildings ? toPence(v.buildings) : null, renewsOn: toDate(v.renewsOn || null), link: v.link || null };
  await prisma.propertyCover.upsert({ where: { propertyId }, create: { agencyId: by.agencyId, propertyId, ...data }, update: data });
  await recordAudit(by, { action: "cover.save", summary: `Saved the insurance on ${property.address}`, targetType: "property", targetId: propertyId });
  return { ok: true, id: propertyId };
}

/** An asset as the rules read it. */
export const plainAsset = <A extends Asset>(a: A) => ({ ...a, boughtOn: day(a.boughtOn), warrantyUntil: day(a.warrantyUntil), serviceDueOn: day(a.serviceDueOn), goneOn: day(a.goneOn) });
export const priceLabel = (a: { priceSource: string | null }) => (a.priceSource && Object.hasOwn(PRICE_SOURCES, a.priceSource) ? PRICE_SOURCES[a.priceSource as keyof typeof PRICE_SOURCES].label : null);
