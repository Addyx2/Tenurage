import type { ComplianceRecord, Property } from "@prisma/client";

import { AGENCY_KINDS, categoryOf, current, KINDS, PROPERTY_KINDS, statusOf, URGENCY, type Kind, type RecordLike, type Status } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

/** The properties compliance covers: on the books to let. */
export const TRACKED = { market: "LET", status: { not: "WITHDRAWN" } } as const;

/** A DATE column comes back as midnight UTC. */
export const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

export type SavedRecord = RecordLike & Pick<ComplianceRecord, "id" | "propertyId" | "reference" | "link" | "notes" | "createdById" | "createdAt">;

export const fromDb = (r: ComplianceRecord): SavedRecord => ({ ...r, issuedOn: day(r.issuedOn), expiresOn: day(r.expiresOn), exemptUntil: day(r.exemptUntil) });

export type TrackedProperty = Pick<Property, "id" | "address" | "postcode" | "status" | "region">;

export interface Item {
  kind: Kind;
  property: TrackedProperty | null;
  record: SavedRecord | null;
  status: Status;
  href: string;
}

export const hrefFor = (kind: Kind, propertyId: string | null) => `/compliance/${categoryOf(kind).slug}/${propertyId ?? kind}`;

/** Everything the agency has to track, most urgent first. `propertyId` narrows it to one property. */
export async function complianceItems(agencyId: string, propertyId?: string): Promise<Item[]> {
  const [properties, rows] = await Promise.all([
    prisma.property.findMany({ where: { agencyId, ...TRACKED, ...(propertyId ? { id: propertyId } : {}) }, select: { id: true, address: true, postcode: true, status: true, region: true }, orderBy: { address: "asc" } }),
    prisma.complianceRecord.findMany({ where: { agencyId, ...(propertyId ? { propertyId } : {}) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
  ]);
  const today = londonDay();
  const byKey = new Map<string, SavedRecord[]>();
  for (const row of rows) {
    const key = `${row.propertyId ?? ""}|${row.kind}`;
    const list = byKey.get(key);
    if (list) list.push(fromDb(row));
    else byKey.set(key, [fromDb(row)]);
  }
  const item = (kind: Kind, property: TrackedProperty | null): Item => {
    const record = current(byKey.get(`${property?.id ?? ""}|${kind}`) ?? []);
    return { kind, property, record, status: statusOf(kind, record, property, today), href: hrefFor(kind, property?.id ?? null) };
  };
  const items = properties.flatMap((p) => PROPERTY_KINDS.map((k) => item(k, p)));
  if (!propertyId) items.push(...AGENCY_KINDS.map((k) => item(k, null)));
  return items.sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || (a.status.date ?? "9999").localeCompare(b.status.date ?? "9999") || (a.property?.address ?? "").localeCompare(b.property?.address ?? "") || KINDS[a.kind].label.localeCompare(KINDS[b.kind].label));
}

export const countStates = (items: Item[]) => ({
  overdue: items.filter((i) => i.status.state === "overdue").length,
  soon: items.filter((i) => i.status.state === "soon").length,
  missing: items.filter((i) => i.status.state === "missing").length,
});
