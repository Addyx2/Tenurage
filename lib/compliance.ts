import { isFileHref } from "@/lib/files/types";
import { addDays } from "@/lib/time";

// What a letting agency in England has to keep in date, and what state each
// thing is in. No database here: lib/compliance-store.ts reads the records.
// Days are "2026-12-22" strings, UK time.
//
// The rules come from official guidance, read on 22 December 2026:
// - Gas: every 12 months; up to 2 months early keeps the old due date.
//   https://www.hse.gov.uk/gas/domestic/faqlandlord.htm
// - Electrical: at least every 5 years.
//   https://www.gov.uk/government/publications/electrical-safety-standards-in-the-private-and-social-rented-sectors-guidance
// - EPC: 10 years, and E or better to let.
//   https://www.gov.uk/buy-sell-your-home/energy-performance-certificates
//   https://www.gov.uk/guidance/domestic-private-rented-property-minimum-energy-efficiency-standard-landlord-guidance
// - Alarms: tested on the day a tenancy starts; no expiry.
//   https://www.gov.uk/government/publications/smoke-and-carbon-monoxide-alarms-explanatory-booklet-for-landlords
// - Rental register: by region.
//   https://www.gov.uk/guidance/register-your-rental-property-service-guidance-for-landlords
// - Client money protection and redress.
//   https://www.gov.uk/government/publications/mandatory-client-money-protection
//   https://www.gov.uk/redress-scheme-estate-agencies

export type Kind = "gas" | "electrical" | "epc" | "alarms" | "licence" | "register" | "cmp" | "redress";

export interface KindInfo {
  label: string;
  issued: string;
  expires: string;
  /** How long one lasts when the office doesn't give an expiry date. */
  months?: number;
  /** The longest gap allowed between the two dates. */
  maxMonths?: number;
  /** It can't have happened yet: a check, an inspection, a test. */
  past?: boolean;
  /** The office must give an expiry date: there's no usual length. */
  expiryRequired?: boolean;
  reference: string;
  /** The "nothing to track" choice. It always needs a note saying why. */
  skip: string;
}

export const KINDS: Record<Kind, KindInfo> = {
  gas: { label: "Gas safety", issued: "Date of the check", expires: "Next check due", months: 12, maxMonths: 14, past: true, reference: "Certificate number", skip: "Nothing to track: there's no gas, or the landlord handles it" },
  electrical: { label: "Electrical safety", issued: "Date of the inspection", expires: "Next inspection due", months: 60, maxMonths: 60, past: true, reference: "Report number", skip: "Nothing to track: the landlord handles it" },
  epc: { label: "Energy rating", issued: "Date of the certificate", expires: "Expires", months: 120, maxMonths: 120, past: true, reference: "Certificate number", skip: "Nothing to track: the building is exempt, or the landlord handles it" },
  alarms: { label: "Smoke and CO alarms", issued: "Date tested", expires: "Remind me to test again (optional)", past: true, reference: "Tested by", skip: "Nothing to track: the landlord handles it" },
  licence: { label: "Property licence", issued: "Licence starts", expires: "Licence ends", expiryRequired: true, reference: "Licence number", skip: "Nothing to track: the council doesn't require one, or the landlord handles it" },
  register: { label: "Rental register", issued: "Date registered", expires: "Renewal due", months: 12, past: true, reference: "Property number (P-XXXX-XXXX)", skip: "Nothing to track: the property is exempt, or the landlord handles it" },
  cmp: { label: "Client money protection", issued: "Membership starts", expires: "Membership ends", expiryRequired: true, reference: "Scheme and membership number", skip: "Nothing to track: we don't hold client money" },
  redress: { label: "Redress scheme", issued: "Membership starts", expires: "Membership ends", expiryRequired: true, reference: "Scheme and membership number", skip: "Nothing to track" },
};

export const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);

/** Each category is a page, a card on Due and a line in the sidebar. */
export interface Category {
  slug: string;
  label: string;
  kinds: Kind[];
  /** About the agency itself, not its properties. */
  agency?: boolean;
  about: string;
}

export const CATEGORIES: Category[] = [
  { slug: "gas", label: "Gas safety", kinds: ["gas"], about: "A Gas Safe engineer checks every 12 months. Checked up to two months early, a property keeps its old due date. Give tenants the record within 28 days, and new tenants before they move in." },
  { slug: "electrical", label: "Electrical safety", kinds: ["electrical"], about: "A qualified person inspects the wiring at least every five years. Give tenants the report within 28 days, and new tenants before they move in." },
  { slug: "epc", label: "Energy ratings", kinds: ["epc"], about: "An energy performance certificate (EPC) lasts 10 years. A property rated F or G can't be let without a registered exemption." },
  { slug: "alarms", label: "Smoke and CO alarms", kinds: ["alarms"], about: "Test every alarm on the day a new tenancy starts, and record it here. There's no set expiry, so Tenurage can't tell you when a new tenancy means another test." },
  { slug: "licences", label: "Property licences", kinds: ["licence"], about: "Some shared homes, and all rented homes in some areas, need a council licence. Check with the council for each property, then record the licence or that none is needed." },
  { slug: "register", label: "Rental register", kinds: ["register"], about: "Landlords in England must register let properties by their region's deadline, and renew every year. The landlord starts it and pays. You can fill in the property's details if they ask you to." },
  { slug: "agency", label: "Your agency", kinds: ["cmp", "redress"], agency: true, about: "The memberships your agency itself needs: client money protection if you hold clients' money, and a redress scheme." },
];

export const PROPERTY_KINDS = CATEGORIES.filter((c) => !c.agency).flatMap((c) => c.kinds);
export const AGENCY_KINDS = CATEGORIES.filter((c) => c.agency).flatMap((c) => c.kinds);
export const categoryOf = (kind: Kind) => CATEGORIES.find((c) => c.kinds.includes(kind))!;

/** When the rental register opens in each region, and the last day to register a let property. */
export const REGIONS: { slug: string; label: string; opens: string; closes: string }[] = [
  { slug: "west-midlands", label: "West Midlands", opens: "2026-12-15", closes: "2027-03-14" },
  { slug: "east-of-england", label: "East of England", opens: "2027-01-15", closes: "2027-04-14" },
  { slug: "east-midlands", label: "East Midlands", opens: "2027-02-15", closes: "2027-05-14" },
  { slug: "south-east", label: "South East", opens: "2027-03-15", closes: "2027-06-14" },
  { slug: "yorkshire", label: "Yorkshire and the Humber", opens: "2027-04-15", closes: "2027-07-14" },
  { slug: "north-west", label: "North West", opens: "2027-05-15", closes: "2027-08-14" },
  { slug: "north-east", label: "North East", opens: "2027-06-15", closes: "2027-09-14" },
  { slug: "london", label: "London", opens: "2027-07-15", closes: "2027-10-14" },
  { slug: "south-west", label: "South West", opens: "2027-08-15", closes: "2027-11-14" },
];
export const regionOf = (slug: string | null | undefined) => REGIONS.find((r) => r.slug === slug);

/** "2028-02-29" + 12 months → "2029-02-28": the last day of a shorter month. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

export interface RecordLike {
  kind: string;
  notNeeded: boolean;
  issuedOn: string | null;
  expiresOn: string | null;
  rating: string | null;
  exemptUntil: string | null;
}

/**
 * The record that counts now, from one property's records of one kind, oldest
 * saved first. The last one saved, unless it was issued before the one already
 * there: that's an old certificate added for the file.
 */
export function current<T extends RecordLike>(records: T[]): T | null {
  return records.reduce<T | null>((now, r) => (now?.issuedOn && r.issuedOn && r.issuedOn < now.issuedOn ? now : r), null);
}

/** The expiry date when the office leaves it blank. */
export function defaultExpiry(kind: Kind, issuedOn: string, previous?: RecordLike | null): string | null {
  const { months } = KINDS[kind];
  if (!months) return null;
  const due = previous?.expiresOn;
  // A gas check done in the two months before it was due keeps the old date.
  if (kind === "gas" && due && issuedOn <= due && issuedOn >= addMonths(due, -2)) return addMonths(due, 12);
  return addMonths(issuedOn, months);
}

export type State = "overdue" | "soon" | "missing" | "ok" | "none";
export interface Status {
  state: State;
  label: string;
  /** The day it runs out, or has to be done by. */
  date: string | null;
}

export const SOON_DAYS = 60;
export const STATE_TONE: Record<State, "red" | "amber" | "green" | "slate"> = { overdue: "red", soon: "amber", missing: "slate", ok: "green", none: "slate" };
export const URGENCY: Record<State, number> = { overdue: 0, soon: 1, missing: 2, ok: 3, none: 4 };

const short = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export const dayLabel = (day: string) => short.format(new Date(`${day}T00:00:00Z`));

/** A property let, or about to be: it has to be on the rental register. An empty one doesn't yet. */
const isLet = (status: string) => status === "LET" || status === "LET_AGREED";

export function statusOf(kind: Kind, record: RecordLike | null, property: { status: string; region: string | null } | null, today: string): Status {
  const soonBy = addDays(today, SOON_DAYS);
  if (record?.notNeeded) return { state: "none", label: "Not needed", date: null };

  if (!record && kind === "register" && property) {
    if (!isLet(property.status)) return { state: "none", label: "Not until it's let", date: null };
    const region = regionOf(property.region);
    if (!region) return { state: "missing", label: "Choose its region", date: null };
    if (region.closes < today) return { state: "overdue", label: `Register: deadline was ${dayLabel(region.closes)}`, date: region.closes };
    if (region.opens > today) return { state: "none", label: `Opens ${dayLabel(region.opens)}`, date: region.opens };
    return { state: "soon", label: `Register by ${dayLabel(region.closes)}`, date: region.closes };
  }
  if (!record) return { state: "missing", label: "No record", date: null };

  const { expiresOn } = record;
  if (expiresOn && expiresOn < today) return { state: "overdue", label: `${kind === "alarms" ? "Test was due" : "Expired"} ${dayLabel(expiresOn)}`, date: expiresOn };
  if (kind === "epc" && record.rating && record.rating > "E") {
    const { exemptUntil } = record;
    if (!exemptUntil || exemptUntil < today) return { state: "overdue", label: `Rated ${record.rating}: below E`, date: exemptUntil };
    if (exemptUntil <= soonBy) return { state: "soon", label: `Exemption ends ${dayLabel(exemptUntil)}`, date: exemptUntil };
  }
  if (expiresOn && expiresOn <= soonBy) return { state: "soon", label: `Due ${dayLabel(expiresOn)}`, date: expiresOn };
  if (expiresOn) return { state: "ok", label: `Until ${dayLabel(expiresOn)}`, date: expiresOn };
  return { state: "ok", label: record.issuedOn ? `${kind === "alarms" ? "Tested" : "From"} ${dayLabel(record.issuedOn)}` : "Recorded", date: null };
}

export type RecordInput = Omit<RecordLike, "kind"> & { reference: string; link: string | null; notes: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Checks the form, and works out the expiry date if it was left blank. */
export function readRecord(kind: Kind, form: Record<string, string>, previous: RecordLike | null, today: string): { data: RecordInput } | { error: string } {
  const info = KINDS[kind];
  const get = (k: string) => (form[k] ?? "").trim();
  const notes = get("notes").slice(0, 1000);
  const reference = get("reference").slice(0, 120);
  const link = get("link");
  if (link && !isFileHref(link) && !/^https:\/\/[^\s]+\.[^\s]+$/i.test(link)) return { error: "The document link must start with https://" };
  if (link.length > 1000) return { error: "That document link is too long." };
  const blank = { issuedOn: null, expiresOn: null, rating: null, exemptUntil: null };
  if (get("notNeeded")) return notes ? { data: { ...blank, notNeeded: true, reference: "", link: link || null, notes } } : { error: "Say in the notes why there's nothing to track." };

  const issuedOn = get("issuedOn");
  if (!isDay(issuedOn) || issuedOn < "1990-01-01") return { error: `Enter a real date for "${info.issued}".` };
  if (info.past && issuedOn > today) return { error: `"${info.issued}" can't be in the future.` };
  const given = get("expiresOn");
  if (given && !isDay(given)) return { error: "Enter a real expiry date." };
  if (!given && info.expiryRequired) return { error: `Enter a date for "${info.expires}".` };
  const expiresOn = given || defaultExpiry(kind, issuedOn, previous);
  if (expiresOn && expiresOn <= issuedOn) return { error: "The expiry date must be after the first date." };
  if (expiresOn && info.maxMonths && expiresOn > addMonths(issuedOn, info.maxMonths)) return { error: `That's too long. The latest it can run to is ${dayLabel(addMonths(issuedOn, info.maxMonths))}.` };

  let rating: string | null = null;
  let exemptUntil: string | null = null;
  if (kind === "epc") {
    rating = get("rating").toUpperCase();
    if (!/^[A-G]$/.test(rating)) return { error: "Choose the energy rating, A to G." };
    const until = get("exemptUntil");
    if (until && !isDay(until)) return { error: "Enter a real date for the exemption." };
    if (rating > "E") exemptUntil = until || null;
  }
  return { data: { notNeeded: false, issuedOn, expiresOn, rating, exemptUntil, reference, link: link || null, notes } };
}
