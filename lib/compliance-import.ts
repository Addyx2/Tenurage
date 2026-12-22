import type { Prisma } from "@prisma/client";

import { current, PROPERTY_KINDS, type Kind } from "@/lib/compliance";
import { fromDb, toDate, TRACKED } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { norm, readRows, type ImportResult, type Problem } from "@/lib/import";

// Expiry dates from a spreadsheet, one row per property. Rows are matched to
// properties already in Tenurage by address and postcode, never guessed. Only
// expiry dates are read, so the record says it was imported and leaves the
// date of the check empty.

const COLUMNS: Record<string, string[]> = {
  address: ["address", "property", "property address", "full address"],
  address1: ["address 1", "address line 1", "line 1", "street"],
  address2: ["address 2", "address line 2", "line 2"],
  town: ["town", "city", "town city", "post town"],
  postcode: ["postcode", "post code", "zip"],
  gas: ["gas safety expiry", "gas expiry", "gas safety", "gas certificate expiry", "gas safety certificate", "gsc expiry", "cp12 expiry", "cp12", "gas"],
  electrical: ["electrical expiry", "eicr expiry", "eicr", "electrical safety expiry", "electrical safety", "electrical"],
  epc: ["epc expiry", "epc expires", "epc expiry date"],
  rating: ["epc rating", "energy rating", "epc band", "epc"],
  licence: ["licence expiry", "license expiry", "hmo licence expiry", "licence ends"],
};
const DATED = ["gas", "electrical", "epc", "licence"] as const satisfies readonly Kind[];
const NAMES: Record<(typeof DATED)[number], string> = { gas: "Gas safety expiry", electrical: "Electrical expiry", epc: "EPC expiry", licence: "Licence expiry" };

export const CERTIFICATES_TEMPLATE = 'Address,Postcode,Gas safety expiry,Electrical expiry,EPC rating,EPC expiry,Licence expiry\n"14 Example Road, Bristol",BS6 5QX,14/03/2027,02/09/2029,C,21/06/2031,\n';

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "14/03/2027", "14 Mar 2027", "2027-03-14" → "2027-03-14". UK order: day first. Null when it isn't a date. */
export function ukDay(raw: string): string | null {
  const s = raw.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, "");
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const num = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s);
  const word = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})[ -](\d{4}|\d{2})$/i.exec(s);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : num ? [num[3], num[2], num[1]] : word ? [word[3], MONTHS.indexOf(word[2]!.slice(0, 3).toLowerCase()) + 1, word[1]] : [];
  if (!y || !m || !d) return null;
  const day = `${Number(y) < 100 ? 2000 + Number(y) : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
}

export interface CertificateRow {
  line: number;
  address: string;
  postcode: string;
  dates: Partial<Record<Kind, string>>;
  rating: string | null;
}

/** Reads the rows without touching the database. */
export function readCertificates(text: string): { good: CertificateRow[]; problems: Problem[] } | { error: string } {
  const read = readRows(text, COLUMNS);
  if ("error" in read) return read;
  const { found } = read;
  if (!found.has("address") && !found.has("address1")) return { error: "No address column found. Add an Address heading, or use the template." };
  if (!found.has("postcode")) return { error: "No postcode column found. Add a Postcode heading, or use the template." };
  if (!DATED.some((k) => found.has(k))) return { error: "No expiry dates found. Add a heading like Gas safety expiry, or use the template." };
  const good: CertificateRow[] = [];
  const problems: Problem[] = [];
  for (const { line, cells: c } of read.rows) {
    const dates: CertificateRow["dates"] = {};
    const bad: string[] = [];
    for (const k of DATED) {
      const raw = (c[k] ?? "").trim();
      if (!raw || /^(n\/?a|none|-)$/i.test(raw)) continue;
      const day = ukDay(raw);
      if (day) dates[k] = day;
      else bad.push(`${NAMES[k]} "${raw.slice(0, 20)}" isn't a date`);
    }
    const letter = (c.rating ?? "").trim().toUpperCase();
    const rating = /^[A-G]\b/.test(letter) ? letter[0]! : null;
    if (dates.epc && !rating) {
      delete dates.epc;
      bad.push("The EPC needs a rating, A to G");
    }
    if (bad.length) problems.push({ line, reason: bad.join("; ") });
    if (Object.keys(dates).length) good.push({ line, address: c.address || [c.address1, c.address2, c.town].filter(Boolean).join(", "), postcode: c.postcode ?? "", dates, rating });
    else if (!bad.length) problems.push({ line, reason: "No expiry dates" });
  }
  return { good, problems };
}

/** Adds a record for each date that's new. Importing a file twice adds nothing the second time. */
export async function importCertificates(agencyId: string, userId: string, text: string): Promise<ImportResult> {
  const read = readCertificates(text);
  if ("error" in read) return { ok: false, error: read.error };
  const [properties, rows] = await Promise.all([
    prisma.property.findMany({ where: { agencyId, ...TRACKED }, select: { id: true, address: true, postcode: true } }),
    prisma.complianceRecord.findMany({ where: { agencyId, propertyId: { not: null }, kind: { in: PROPERTY_KINDS } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
  ]);
  const key = (address: string, postcode: string) => `${norm(address)}|${postcode.toUpperCase().replace(/\s+/g, "")}`;
  const byAddress = new Map<string, string | null>();
  // Two properties at one address: null, so neither gets the other's certificate.
  for (const p of properties) byAddress.set(key(p.address, p.postcode), byAddress.has(key(p.address, p.postcode)) ? null : p.id);
  const held = new Map<string, ReturnType<typeof fromDb>[]>();
  for (const r of rows) held.set(`${r.propertyId}|${r.kind}`, [...(held.get(`${r.propertyId}|${r.kind}`) ?? []), fromDb(r)]);

  const create: Prisma.ComplianceRecordCreateManyInput[] = [];
  const problems = [...read.problems];
  const seen = new Set<string>();
  let already = 0;
  for (const row of read.good) {
    const id = byAddress.get(key(row.address, row.postcode));
    if (!id) {
      problems.push({ line: row.line, reason: id === null ? "More than one property to let has this address" : "No property to let with this address and postcode" });
      continue;
    }
    for (const [kind, expiresOn] of Object.entries(row.dates)) {
      const now = current(held.get(`${id}|${kind}`) ?? []);
      const rating = kind === "epc" ? row.rating : null;
      // Never replace what's there with something that runs out sooner.
      if (seen.has(`${id}|${kind}`) || (now?.expiresOn && now.expiresOn >= expiresOn)) { already++; continue; }
      seen.add(`${id}|${kind}`);
      create.push({ agencyId, propertyId: id, kind, expiresOn: toDate(expiresOn), rating, notes: "Imported from a spreadsheet", createdById: userId });
    }
  }
  if (create.length) await prisma.complianceRecord.createMany({ data: create });
  return { ok: true, added: create.length, already, problems: problems.sort((a, b) => a.line - b.line) };
}
