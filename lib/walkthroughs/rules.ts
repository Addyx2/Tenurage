import type { Status } from "@/lib/compliance";

// What a walkthrough is made of, shared by the browser and the server.

export const KINDS = {
  tour: { label: "Tour", help: "Show people round. Once it's locked, you can share it by link." },
  move_in: { label: "Move-in check", help: "The rooms and what's in them, as they were on the day." },
  move_out: { label: "Move-out check", help: "The same rooms when the tenant leaves, to set beside the move-in check." },
  assets: { label: "Asset record", help: "Everything in the property, named and priced." },
} as const;
export type Kind = keyof typeof KINDS;
export const isKind = (k: string | undefined): k is Kind => !!k && Object.hasOwn(KINDS, k);
export const kindLabel = (k: string) => (isKind(k) ? KINDS[k].label : k);

export const ROOM_NAMES = ["Living room", "Kitchen", "Hall", "Bedroom 1", "Bedroom 2", "Bedroom 3", "Bathroom", "Dining room", "Utility room", "Garden"];
export const MAX_ROOMS = 30;

export const CATEGORIES = { appliance: "Appliance", furniture: "Furniture", electronics: "Electronics", soft: "Curtains, carpets and bedding", fixture: "Fixture or fitting", system: "Heating, water or electrics", decor: "Decoration", other: "Other" } as const;
export type Category = keyof typeof CATEGORIES;
export const isCategory = (c: string | undefined): c is Category => !!c && Object.hasOwn(CATEGORIES, c);

export const CONDITIONS = ["New", "Good", "Worn", "Damaged"] as const;

// Taking a room. Someone stands in the middle and turns round, holding the
// phone upright, and Tenurage takes each photo when the phone points the right
// way. Which way to turn, and the two places it asks to see again at the end,
// are picked at random by the server as the room starts, so photos prepared
// earlier won't fit.

export interface Plan {
  turn: "left" | "right";
  /** Degrees to the left of the first photo. */
  checks: [number, number];
}
export interface Shot {
  yaw: number;
  pitch: number;
  /** One of the two looks back. */
  check?: boolean;
}

/** How far up and down the second and third times round look. */
export const TILT = 50;
/** How close to a shot the phone has to point, in degrees. */
export const AIM = 5;

export function newPlan(random: () => number = Math.random): Plan {
  const first = Math.floor(random() * 360);
  return { turn: random() < 0.5 ? "left" : "right", checks: [first, (first + 90 + Math.floor(random() * 180)) % 360] };
}

/** Every photo a room needs, in order. */
export function planShots(plan: Plan): Shot[] {
  const way = plan.turn === "left" ? 1 : -1;
  const round = (n: number, pitch: number): Shot[] => Array.from({ length: n }, (_, i) => ({ yaw: wrap((way * i * 360) / n), pitch }));
  return [...round(12, 0), ...round(8, TILT), ...round(8, -TILT), ...plan.checks.map((yaw) => ({ yaw: wrap(yaw), pitch: 0, check: true }))];
}

/** An angle as -180 to 180. */
export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** How far apart two ways of pointing are, in degrees. */
export function apart(a: { yaw: number; pitch: number }, b: { yaw: number; pitch: number }): number {
  const r = Math.PI / 180;
  const dot = Math.sin(a.pitch * r) * Math.sin(b.pitch * r) + Math.cos(a.pitch * r) * Math.cos(b.pitch * r) * Math.cos((a.yaw - b.yaw) * r);
  return Math.acos(Math.min(1, Math.max(-1, dot))) / r;
}

/** Software cameras name themselves. Someone set on it can hide the name, so this only stops the easy ones. */
export const softwareCamera = (label: string) => /virtual|obs\b|manycam|snap ?camera|xsplit|droidcam|iriun|epoccam|e2esoft|vcam|splitcam|camtwist/i.test(label);

/** Metres between two places. */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

// What's known about how the photos were taken, in words.

interface PhotoFacts {
  shot: number;
  takenAt: Date;
  receivedAt: Date;
  matchedAt: Date | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  doubt: string | null;
}
export interface Check {
  ok: boolean | null;
  label: string;
  detail: string;
}
/** A postcode covers a street or so, and its point can be at the far end. */
const NEAR_METRES = 300;
const PROMPT_MS = 2 * 60_000;

export function checksOn(photos: PhotoFacts[], home: { lat: number | null; lng: number | null }): Check[] {
  const n = photos.length;
  const of = (k: number) => (k === n ? `all ${n} photos` : `${k} of ${n} photos`);
  const matched = photos.filter((p) => p.matchedAt).length;
  const prompt = photos.filter((p) => Math.abs(p.receivedAt.getTime() - p.takenAt.getTime()) <= PROMPT_MS).length;
  const placed = photos.filter((p) => p.lat !== null && p.lng !== null);
  const near = home.lat === null || home.lng === null ? null : placed.filter((p) => metresBetween({ lat: p.lat!, lng: p.lng! }, { lat: home.lat!, lng: home.lng! }) <= NEAR_METRES + Math.min(p.accuracy ?? 0, 500)).length;
  const doubted = photos.filter((p) => p.doubt).length;
  return [
    { ok: matched === n, label: "Unchanged since they were taken", detail: `The fingerprint sent as each was taken matches ${of(matched)}.` },
    { ok: prompt === n, label: "Reported as they were taken", detail: `Tenurage heard about ${of(prompt)} within 2 minutes.` },
    near === null || placed.length === 0
      ? { ok: null, label: "Taken at the property", detail: placed.length ? "The postcode couldn't be looked up, so this isn't known." : "The phone didn't share its location, so this isn't known." }
      : { ok: near === n, label: "Taken at the property", detail: `The phone put ${of(near)} near the postcode.` },
    ...(doubted ? [{ ok: false, label: "Of the real room", detail: `Swarmp thinks ${doubted === 1 ? "1 photo" : `${doubted} photos`} may be of a screen or a print. Look at ${doubted === 1 ? "it" : "them"} before you rely on this.` }] : []),
  ];
}

// Prices. "Checked" means Tenurage saw the price itself, not that someone typed it.

export const PRICE_SOURCES = {
  shop: { label: "Checked with the shop", checked: true },
  search: { label: "Checked on Google Shopping", checked: true },
  receipt: { label: "From a receipt", checked: false },
  typed: { label: "Not checked", checked: false },
} as const;
export type PriceSource = keyof typeof PRICE_SOURCES;
export const priceSource = (s: string | null) => (s && Object.hasOwn(PRICE_SOURCES, s) ? PRICE_SOURCES[s as PriceSource] : null);

/** What it would cost to buy everything again, and how much of that has been checked. */
export function totals(items: { quantity: number; pricePence: number | null; priceSource: string | null }[]) {
  const priced = items.filter((i) => i.pricePence !== null);
  const sum = (list: typeof items) => list.reduce((t, i) => t + (i.pricePence ?? 0) * i.quantity, 0);
  return { all: sum(priced), checked: sum(priced.filter((i) => priceSource(i.priceSource)?.checked)), receipts: sum(priced.filter((i) => i.priceSource === "receipt")), unpriced: items.length - priced.length };
}

// What's different between two records.

export const CHANGES = {
  damaged: { label: "Damaged", tone: "red" },
  missing: { label: "Missing", tone: "red" },
  dirty: { label: "Needs cleaning", tone: "amber" },
  added: { label: "Left behind or added", tone: "blue" },
  different: { label: "Different", tone: "neutral" },
} as const;
export type ChangeKind = keyof typeof CHANGES;
export const isChange = (k: string | undefined): k is ChangeKind => !!k && Object.hasOwn(CHANGES, k);

/** Two names for the same room, however they were typed. */
export const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** "Grace Lin and Owen Price" as two people. */
export const eachTenant = (tenants: string): string[] => [...new Set(tenants.split(/\s*(?:,|;|&|\+|\band\b)\s*/i).map((n) => n.trim()).filter(Boolean))].slice(0, 10);

export interface Signer {
  name: string;
  signedAt: Date | null;
}
/** "Signed by both", "Owen Price hasn't signed", as Legals shows it. Null when nobody has been asked. */
export function signState(all: Signer[]): Status | null {
  if (!all.length) return null;
  const left = all.filter((s) => !s.signedAt);
  if (!left.length) return { state: "ok", label: all.length === 1 ? "Signed" : all.length === 2 ? "Both signed" : `All ${all.length} signed`, date: null };
  return { state: "soon", label: left.length === 1 ? `${left[0]!.name} hasn't signed` : `${left.length} haven't signed`, date: null };
}
