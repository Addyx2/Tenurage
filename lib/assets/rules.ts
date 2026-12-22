import { dayLabel, type Status } from "@/lib/compliance";
import { addDays } from "@/lib/time";
import type { FoundPrice } from "@/lib/walkthroughs/prices";
import { priceSource, type Category } from "@/lib/walkthroughs/rules";

// What's in a property, shared by the browser and the server: whose it is,
// what it would cost new, what it's worth now, and what needs seeing to. An
// asset stands on its own. Walkthroughs, receipts and repairs back it up.

export const OWNERS = { landlord: "Landlord or seller", tenant: "Tenant", agency: "The agency" } as const;
export type Owner = keyof typeof OWNERS;
export const isOwner = (o: string | undefined): o is Owner => !!o && Object.hasOwn(OWNERS, o);

/** Fixed to the building unless someone says otherwise. Insurers draw the line themselves, so it can be changed on each asset. */
export const usuallyFixed = (category: string) => (["fixture", "system"] satisfies Category[] as string[]).includes(category);

export const TDS_GUIDE = { label: "TDS's guide to product lifespans", url: "https://nrla.org.uk/tds-product-lifespan-guide" };
/**
 * How many years things last, from the Tenancy Deposit Scheme's guide: the
 * middle of its range for medium quality, rounded up. Anything it doesn't
 * cover is left unknown until someone, or Swarmp with a source, says.
 */
const LIVES: [RegExp, number][] = [
  [/\b(jute|seagrass|sisal|coir)\b/i, 8],
  [/\bcarpets?\b/i, 7],
  [/\b(laminate|vinyl|lino)\b/i, 8],
  [/\bwashing machine\b|\bwasher\b(?! ?dryer)/i, 7],
  [/\bdishwasher\b/i, 10],
  [/\b(oven|cooker|hob)\b/i, 12],
  [/\bmattress(es)?\b/i, 8],
  [/\bcurtains?\b/i, 10],
  [/\bblinds?\b/i, 8],
];

export interface Lasts {
  years: number;
  from: string;
  /** Where to read it, if it's on the web. */
  url: string | null;
}
export function lasts(a: { name: string; lifeYears: number | null; lifeFrom: string }): Lasts | null {
  if (a.lifeYears) return { years: a.lifeYears, from: a.lifeFrom.startsWith("https://") ? new URL(a.lifeFrom).hostname.replace(/^www\./, "") : a.lifeFrom || "The office", url: a.lifeFrom.startsWith("https://") ? a.lifeFrom : null };
  const known = LIVES.find(([what]) => what.test(a.name));
  return known ? { years: known[1], from: TDS_GUIDE.label, url: TDS_GUIDE.url } : null;
}

/** Whole and part years between two days. */
export const yearsBetween = (from: string, to: string) => Math.max(0, (Date.parse(to) - Date.parse(from)) / 86_400_000 / 365.25);
/** "3 years", "8 months". */
export function ageLabel(boughtOn: string, today: string): string {
  const months = Math.floor(yearsBetween(boughtOn, today) * 12 + 0.05);
  const n = months < 24 ? months : Math.floor(months / 12);
  return months < 1 ? "New" : `${n} ${months < 24 ? "month" : "year"}${n === 1 ? "" : "s"} old`;
}

export interface ToValue {
  name: string;
  quantity: number;
  pricePence: number | null;
  priceSource: string | null;
  boughtOn: string | null;
  lifeYears: number | null;
  lifeFrom: string;
}
export type Worth = { pence: number; left: number; lasts: Lasts } | { pence: null; needs: string[] };
/**
 * What it's worth now, worked out the way deposit schemes do: the price new,
 * shared evenly over the years one lasts, for the years it has left. It's
 * nothing once those are up, even if it still works.
 */
export function worthNow(a: ToValue, today: string): Worth {
  const life = lasts(a);
  if (a.pricePence === null || !a.boughtOn || !life) return { pence: null, needs: [a.pricePence === null && "its price new", !a.boughtOn && "when it was bought", !life && "how long one lasts"].filter((x): x is string => !!x) };
  const left = Math.max(0, life.years - yearsBetween(a.boughtOn, today));
  return { pence: Math.round((a.pricePence * a.quantity * left) / life.years), left, lasts: life };
}

export interface Sums {
  count: number;
  /** To buy it all again new, and how much of that Tenurage checked itself. */
  replace: number;
  checked: number;
  unpriced: number;
  worth: number;
  /** How many could be given a worth. */
  valued: number;
}
export function sums(list: ToValue[], today: string): Sums {
  const s: Sums = { count: 0, replace: 0, checked: 0, unpriced: 0, worth: 0, valued: 0 };
  for (const a of list) {
    s.count += a.quantity;
    if (a.pricePence === null) s.unpriced++;
    const cost = (a.pricePence ?? 0) * a.quantity;
    s.replace += cost;
    if (priceSource(a.priceSource)?.checked) s.checked += cost;
    const w = worthNow(a, today);
    if (w.pence !== null) {
      s.worth += w.pence;
      s.valued++;
    }
  }
  return s;
}

/** What a landlord's contents policy would have to replace. */
export const isContents = (a: { belongsTo: string; fixed: boolean }) => a.belongsTo === "landlord" && !a.fixed;

/** The contents on record beside the sum on the policy. It says how they compare, never what to buy. */
export function coverStatus(contentsPence: number | null, contents: Sums, pounds: (pence: number) => string): Status {
  if (contentsPence === null) return { state: "missing", label: "No contents sum recorded", date: null };
  if (contents.replace > contentsPence) return { state: "overdue", label: `${pounds(contents.replace - contentsPence)} more here than the policy covers`, date: null };
  if (contents.unpriced) return { state: "soon", label: `${contents.unpriced} without a price`, date: null };
  return { state: "ok", label: "The policy covers what's recorded", date: null };
}

export interface Recall {
  title: string;
  url: string;
  /** The day it was published. */
  on: string;
  /** Who checked and said it isn't for this one, or has been dealt with. */
  cleared?: string;
}

/** What Swarmp found on the web or a photo. Nothing here counts until someone uses it. */
export interface Found {
  at: number;
  brand?: string;
  model?: string;
  serial?: string;
  details?: string;
  lifeYears?: number;
  lifeFrom?: string;
  price?: FoundPrice;
  sources: { title: string; url: string }[];
}

const SOON = 60;
export interface Dated {
  id: string;
  name: string;
  recallOpen: boolean;
  serviceDueOn: string | null;
  warrantyUntil: string | null;
}
/** What needs seeing to, most pressing first. */
export function needs(a: Dated, today: string): Status[] {
  const soon = addDays(today, SOON);
  const out: Status[] = [];
  if (a.recallOpen) out.push({ state: "overdue", label: "May be recalled", date: null });
  if (a.serviceDueOn && a.serviceDueOn < today) out.push({ state: "overdue", label: `Service was due ${dayLabel(a.serviceDueOn)}`, date: a.serviceDueOn });
  else if (a.serviceDueOn && a.serviceDueOn <= soon) out.push({ state: "soon", label: `Service due ${dayLabel(a.serviceDueOn)}`, date: a.serviceDueOn });
  if (a.warrantyUntil && a.warrantyUntil >= today && a.warrantyUntil <= soon) out.push({ state: "soon", label: `Guarantee ends ${dayLabel(a.warrantyUntil)}`, date: a.warrantyUntil });
  return out;
}

interface Backing {
  photoFileId: string | null;
  link: string | null;
  serial: string;
  boughtOn: string | null;
  priceSource: string | null;
  /** The walkthroughs it was recorded in. */
  seen: { photo: boolean; locked: boolean }[];
}
/** What there is to show if someone questions an asset. None of it is needed to record one. */
export function backing(a: Backing): { label: string; ok: boolean; detail: string }[] {
  const live = a.seen.filter((s) => s.photo);
  const source = priceSource(a.priceSource);
  return [
    live.length ? { label: "Photographed live", ok: true, detail: live.some((s) => s.locked) ? "In a locked walkthrough, which can't be changed." : "In a walkthrough. Lock it so it can't be changed." } : { label: "Photographed live", ok: false, detail: a.photoFileId ? "There's a photo, but it was uploaded. One from a walkthrough shows where and when it was taken." : "No photo yet." },
    { label: "Price checked", ok: !!source && (source.checked || a.priceSource === "receipt"), detail: source ? (a.priceSource === "receipt" ? "There's a receipt." : source.checked ? "Tenurage read it from the shop." : "Someone typed it in, so nobody can check it.") : "No price yet." },
    { label: "When it was bought", ok: !!a.boughtOn, detail: a.boughtOn ? dayLabel(a.boughtOn) : "Not recorded." },
    { label: "Serial number", ok: !!a.serial, detail: a.serial || "Not recorded." },
    { label: "Paperwork", ok: !!a.link || a.priceSource === "receipt", detail: a.link || a.priceSource === "receipt" ? "Kept with it." : "No receipt, guarantee or manual." },
  ];
}
