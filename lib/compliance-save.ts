import { recordAudit } from "@/lib/audit";
import { AGENCY_KINDS, current, isKind, KINDS, PROPERTY_KINDS, readRecord, regionOf, type Kind } from "@/lib/compliance";
import { fromDb, toDate, TRACKED } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { wrong, type Actor } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";

/** Adds a certificate, licence, test or membership. Earlier ones stay as history. */
export async function saveRecord(by: Actor, values: Record<string, string>): Promise<{ ok: true; id: string; kind: Kind; propertyId: string | null } | { ok: false; error: string }> {
  const { agencyId } = by;
  const kind = values.kind ?? "";
  const propertyId = values.propertyId || null;
  if (!isKind(kind) || !(propertyId ? PROPERTY_KINDS : AGENCY_KINDS).includes(kind)) return wrong("Something's missing from the form. Reload the page and try again.");
  const property = propertyId ? await prisma.property.findFirst({ where: { id: propertyId, agencyId, ...TRACKED }, select: { address: true } }) : null;
  if (propertyId && !property) return wrong("That property isn't there any more, or isn't to let.");
  const earlier = await prisma.complianceRecord.findMany({ where: { agencyId, propertyId, kind }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const read = readRecord(kind, values, current(earlier.map(fromDb)), londonDay());
  if ("error" in read) return wrong(read.error);
  const { issuedOn, expiresOn, exemptUntil, ...rest } = read.data;
  const saved = await prisma.complianceRecord.create({ data: { agencyId, propertyId, kind, createdById: by.id, ...rest, issuedOn: toDate(issuedOn), expiresOn: toDate(expiresOn), exemptUntil: toDate(exemptUntil) } });
  await recordAudit(by, { action: "compliance.record", summary: `Recorded ${KINDS[kind].label.toLowerCase()} for ${property?.address ?? "the agency"}`, targetType: "compliance", targetId: saved.id, metadata: { kind, propertyId, ...read.data } });
  return { ok: true, id: saved.id, kind, propertyId };
}

/** Sets a property's region, or the region of every property to let that has none. Null when it isn't a region. */
export async function setRegion(by: Actor, slug: string, propertyId: string | null): Promise<number | null> {
  const region = regionOf(slug);
  if (!region) return null;
  const { count } = await prisma.property.updateMany({ where: { agencyId: by.agencyId, ...(propertyId ? { id: propertyId } : { ...TRACKED, region: null }) }, data: { region: region.slug } });
  if (count) await recordAudit(by, { action: "property.region", summary: `Set the region to ${region.label} for ${count} ${count === 1 ? "property" : "properties"}`, ...(propertyId ? { targetType: "property", targetId: propertyId } : {}) });
  return count;
}
