import type { Prisma } from "@prisma/client";

import { parseCsv } from "@/lib/csv";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { full, roomFor } from "@/lib/plans/usage";
import { applicantSchema, propertySchema, tidyPostcode } from "@/lib/validation";

// Bringing an agency's records in from a spreadsheet. Column names are matched
// loosely, so an export from another system mostly works as it is. A row that
// can't be used is reported with its number and why; the rest still come in.
// Someone already in Tenurage (same mobile or email; same address and
// postcode) is left alone, so importing a file twice changes nothing.

export const MAX_ROWS = 5000;

const APPLICANT_COLUMNS: Record<string, string[]> = {
  name: ["name", "full name", "applicant", "applicant name", "contact", "contact name"],
  firstName: ["first name", "firstname", "forename", "given name"],
  lastName: ["last name", "lastname", "surname", "family name"],
  phone: ["mobile", "mobile number", "mobile phone", "phone", "phone number", "telephone", "tel"],
  email: ["email", "email address", "e mail"],
  market: ["looking to", "buy or rent", "type", "applicant type", "market", "for"],
  minBedrooms: ["min bedrooms", "minimum bedrooms", "bedrooms", "beds", "min beds"],
  maxPrice: ["budget", "max price", "maximum price", "max rent", "maximum rent", "max budget", "price to", "rent to", "price", "rent"],
  areas: ["areas", "area", "locations", "location", "preferred areas", "postcodes"],
  notes: ["notes", "comments", "requirements"],
};

const PROPERTY_COLUMNS: Record<string, string[]> = {
  market: ["for", "sale or let", "market", "listing type", "department", "to let or for sale"],
  address: ["address", "property", "property address", "full address"],
  address1: ["address 1", "address line 1", "line 1", "street"],
  address2: ["address 2", "address line 2", "line 2"],
  town: ["town", "city", "town city", "post town"],
  postcode: ["postcode", "post code", "zip"],
  kind: ["type", "property type", "kind"],
  bedrooms: ["bedrooms", "beds", "no of bedrooms", "number of bedrooms"],
  price: ["price", "asking price", "rent", "monthly rent", "rent pcm", "guide price"],
  summary: ["summary", "description", "short description"],
  features: ["features", "key features"],
};

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function readRows(text: string, columns: Record<string, string[]>): { rows: { line: number; cells: Record<string, string> }[]; found: Set<string> } | { error: string } {
  const [header, ...body] = parseCsv(text);
  if (!header || body.length === 0) return { error: "That file has no rows under its headings." };
  if (body.length > MAX_ROWS) return { error: `That file has ${body.length.toLocaleString("en-GB")} rows. Import up to ${MAX_ROWS.toLocaleString("en-GB")} at a time.` };
  const headings = header.map(norm);
  const at = new Map<string, number>();
  for (const [field, names] of Object.entries(columns)) {
    // Names are in order of preference; a column feeds one field only.
    const i = names.map((n) => headings.indexOf(n)).find((x) => x >= 0 && ![...at.values()].includes(x));
    if (i !== undefined) at.set(field, i);
  }
  return { found: new Set(at.keys()), rows: body.map((r, i) => ({ line: i + 2, cells: Object.fromEntries([...at].map(([f, c]) => [f, r[c] ?? ""])) })) };
}

/** "£1,450 pcm" → 1450, "£325k" → 325000. Weekly and yearly rents become monthly. Null when it isn't an amount. */
export function amount(raw: string): number | null {
  const m = /^[^\d]*([\d,]+(?:\.\d+)?)\s*(k|m)?\b(.*)$/i.exec(raw.trim());
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, "")) * ({ k: 1_000, m: 1_000_000 }[m[2]?.toLowerCase() ?? ""] ?? 1);
  const per = m[3]!.toLowerCase();
  if (/\d/.test(per)) return null;
  if (/pw|week/.test(per)) return Math.round((n * 52) / 12);
  if (/pa\b|year|annum|annual/.test(per)) return Math.round(n / 12);
  return Math.round(n);
}

function marketOf(raw: string): "SALE" | "LET" | null {
  const s = norm(raw);
  if (/\b(let|lets|letting|lettings|rent|rental|rentals|renting|tenant)\b/.test(s)) return "LET";
  if (/\b(sale|sales|sell|selling|buy|buying|buyer|purchase|purchaser)\b/.test(s)) return "SALE";
  return null;
}

function kindOf(raw: string): string {
  const s = norm(raw);
  if (/bungalow/.test(s)) return "bungalow";
  if (/flat|apartment|maisonette|studio|penthouse/.test(s)) return "flat";
  if (/house|terrace|detached|cottage|mews/.test(s)) return "house";
  return "other";
}

export interface Problem {
  line: number;
  reason: string;
}
export type ImportResult = { ok: true; added: number; already: number; problems: Problem[]; /** Good rows there was no room for, and why. */ leftOut?: { count: number; why: string } } | { ok: false; error: string };

export type Market = "SALE" | "LET";
type Draft<T> = { data: T; line: number };

/** Reads the rows without touching the database. `fallback` is used where the file doesn't say sale or let. */
export function readApplicants(text: string, fallback: Market) {
  const read = readRows(text, APPLICANT_COLUMNS);
  if ("error" in read) return read;
  const { found } = read;
  if (!found.has("name") && !(found.has("firstName") && found.has("lastName"))) return { error: "No name column found. Add headings like First name and Last name, or use the template." };
  if (!found.has("maxPrice")) return { error: "No budget column found. Add a heading like Budget, or use the template." };
  if (!found.has("phone") && !found.has("email")) return { error: "No mobile or email column found. Swarmp Push needs a mobile to text people." };
  const good: Draft<Omit<Prisma.ApplicantCreateManyInput, "agencyId">>[] = [];
  const problems: Problem[] = [];
  for (const { line, cells: c } of read.rows) {
    const words = (c.name ?? "").replace(/^(mr|mrs|ms|miss|dr|mx)\.?\s+/i, "").split(/\s+/).filter(Boolean);
    const maxPrice = amount(c.maxPrice ?? "");
    const parsed = applicantSchema.safeParse({
      firstName: c.firstName || words[0] || "",
      lastName: c.lastName || words.slice(1).join(" "),
      phone: "",
      email: c.email ?? "",
      market: marketOf(c.market ?? "") ?? fallback,
      minBedrooms: parseInt(c.minBedrooms || "0", 10),
      maxPrice: maxPrice ?? 0,
      areas: (c.areas ?? "").replace(/[;/|]/g, ","),
      notes: (c.notes ?? "").slice(0, 1000),
    });
    // Excel drops the first 0 of a phone number.
    const phone = toE164(/^7\d{9}$/.test((c.phone ?? "").replace(/\s/g, "")) ? `0${c.phone}` : c.phone);
    if (!parsed.success) problems.push({ line, reason: parsed.error.issues[0]?.path[0] === "minBedrooms" ? "Bedrooms isn't a number from 0 to 20" : (parsed.error.issues[0]?.message ?? "Couldn't be read") });
    else if (c.phone && !phone && !parsed.data.email) problems.push({ line, reason: `"${c.phone.slice(0, 30)}" isn't a phone number, and there's no email` });
    else if (!phone && !parsed.data.email) problems.push({ line, reason: "No mobile or email" });
    else {
      const { areas, email, ...rest } = parsed.data;
      good.push({ line, data: { ...rest, phone, email: email.toLowerCase() || null, areas: areas.split(/[\n,]/).map((a) => a.trim()).filter(Boolean).slice(0, 12) } });
    }
  }
  return { good, problems };
}

export function readProperties(text: string, fallback: Market) {
  const read = readRows(text, PROPERTY_COLUMNS);
  if ("error" in read) return read;
  const { found } = read;
  if (!found.has("address") && !found.has("address1")) return { error: "No address column found. Add an Address heading, or use the template." };
  if (!found.has("postcode")) return { error: "No postcode column found. Add a Postcode heading, or use the template." };
  if (!found.has("price")) return { error: "No price column found. Add a Price or Rent heading, or use the template." };
  const good: Draft<Omit<Prisma.PropertyCreateManyInput, "agencyId">>[] = [];
  const problems: Problem[] = [];
  for (const { line, cells: c } of read.rows) {
    const parsed = propertySchema.safeParse({
      market: marketOf(c.market ?? "") ?? fallback,
      address: c.address || [c.address1, c.address2, c.town].filter(Boolean).join(", "),
      postcode: c.postcode ?? "",
      kind: kindOf(c.kind ?? ""),
      bedrooms: parseInt(c.bedrooms || "0", 10),
      price: amount(c.price ?? "") ?? 0,
      summary: (c.summary ?? "").slice(0, 2000),
      features: (c.features ?? "").replace(/[;|]/g, "\n").slice(0, 1000),
    });
    if (!parsed.success) problems.push({ line, reason: parsed.error.issues[0]?.path[0] === "bedrooms" ? "Bedrooms isn't a number from 0 to 20" : (parsed.error.issues[0]?.message ?? "Couldn't be read") });
    else good.push({ line, data: { ...parsed.data, postcode: tidyPostcode(parsed.data.postcode), features: parsed.data.features.split(/[\n,]/).map((f) => f.trim()).filter(Boolean).slice(0, 20) } });
  }
  return { good, problems };
}

export async function importApplicants(agencyId: string, text: string, fallback: Market): Promise<ImportResult> {
  const read = readApplicants(text, fallback);
  if ("error" in read) return { ok: false, error: read.error! };
  const existing = await prisma.applicant.findMany({ where: { agencyId }, select: { phone: true, email: true } });
  const seen = new Set(existing.flatMap((a) => [a.phone, a.email?.toLowerCase()]).filter(Boolean));
  const fresh = read.good.filter(({ data }) => {
    const keys = [data.phone, data.email].filter((k): k is string => Boolean(k));
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
  if (fresh.length) await prisma.applicant.createMany({ data: fresh.map(({ data }) => ({ agencyId, ...data })) });
  return { ok: true, added: fresh.length, already: read.good.length - fresh.length, problems: read.problems };
}

export async function importProperties(agencyId: string, text: string, fallback: Market): Promise<ImportResult> {
  const read = readProperties(text, fallback);
  if ("error" in read) return { ok: false, error: read.error! };
  const key = (p: { address: string; postcode: string; market: string }) => `${norm(p.address)}|${norm(p.postcode)}|${p.market}`;
  const seen = new Set((await prisma.property.findMany({ where: { agencyId }, select: { address: true, postcode: true, market: true } })).map(key));
  const fresh = read.good.filter(({ data }) => !seen.has(key(data)) && seen.add(key(data)));
  const adding = fresh.slice(0, await roomFor(agencyId, "properties"));
  if (adding.length) await prisma.property.createMany({ data: adding.map(({ data }) => ({ agencyId, ...data })) });
  const count = fresh.length - adding.length;
  return { ok: true, added: adding.length, already: read.good.length - fresh.length, problems: read.problems, ...(count ? { leftOut: { count, why: (await full(agencyId, "properties"))! } } : {}) };
}

export const TEMPLATES = {
  applicants: 'First name,Last name,Mobile,Email,Looking to,Min bedrooms,Budget,Areas,Notes\nJordan,Example,07700 900123,jordan@example.com,Rent,2,1500,"BS6, BS7",Has a cat\n',
  properties: 'For,Address,Postcode,Type,Bedrooms,Price,Summary,Features\nLet,"14 Example Road, Bristol",BS6 5QX,Flat,2,1450,Second-floor flat with a bay window,"Garden, Unfurnished"\n',
};
