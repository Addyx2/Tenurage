"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { AGENCY_KINDS, current, isKind, KINDS, PROPERTY_KINDS, readRecord, regionOf } from "@/lib/compliance";
import { fromDb, hrefFor, toDate, TRACKED } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

export interface RecordState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a certificate, licence, test or membership. Earlier ones stay as history. */
export async function saveRecordAction(prev: RecordState, form: FormData): Promise<RecordState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
  const fail = (error: string): RecordState => ({ error, values, attempt: (prev.attempt ?? 0) + 1 });
  const kind = values.kind ?? "";
  const propertyId = values.propertyId || null;
  if (!isKind(kind) || !(propertyId ? PROPERTY_KINDS : AGENCY_KINDS).includes(kind)) return fail("Something's missing from the form. Reload the page and try again.");
  const property = propertyId ? await prisma.property.findFirst({ where: { id: propertyId, agencyId: user.agencyId, ...TRACKED }, select: { address: true } }) : null;
  if (propertyId && !property) return fail("That property isn't there any more, or isn't to let.");
  const earlier = await prisma.complianceRecord.findMany({ where: { agencyId: user.agencyId, propertyId, kind }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const read = readRecord(kind, values, current(earlier.map(fromDb)), londonDay());
  if ("error" in read) return fail(read.error);
  const { issuedOn, expiresOn, exemptUntil, ...rest } = read.data;
  const saved = await prisma.complianceRecord.create({ data: { agencyId: user.agencyId, propertyId, kind, createdById: user.id, ...rest, issuedOn: toDate(issuedOn), expiresOn: toDate(expiresOn), exemptUntil: toDate(exemptUntil) } });
  await recordAudit(user, { action: "compliance.record", summary: `Recorded ${KINDS[kind].label.toLowerCase()} for ${property?.address ?? "the agency"}`, targetType: "compliance", targetId: saved.id, metadata: { kind, propertyId, ...read.data } });
  revalidatePath("/compliance", "layout");
  redirect(`${hrefFor(kind, propertyId)}?saved=1`);
}

/** Takes out a record saved by mistake. What it said stays in the audit trail. */
export async function removeRecordAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const row = await prisma.complianceRecord.findFirst({ where: { id: String(form.get("recordId") ?? ""), agencyId: user.agencyId }, include: { property: { select: { address: true } } } });
  if (!row || !isKind(row.kind)) redirect("/compliance");
  const { property, ...record } = row;
  await prisma.complianceRecord.deleteMany({ where: { id: row.id, agencyId: user.agencyId } });
  await recordAudit(user, { action: "compliance.remove", summary: `Removed a ${KINDS[row.kind].label.toLowerCase()} record for ${property?.address ?? "the agency"}`, targetType: "compliance", targetId: row.id, metadata: JSON.parse(JSON.stringify(record)) });
  revalidatePath("/compliance", "layout");
  redirect(`${hrefFor(row.kind, row.propertyId)}?removed=1`);
}

/** Sets a property's region, or the region of every property to let that has none. */
export async function setRegionAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const region = regionOf(String(form.get("region") ?? ""));
  const propertyId = String(form.get("propertyId") ?? "");
  const back = propertyId ? hrefFor("register", propertyId) : "/compliance/register";
  if (!region) redirect(back);
  const { count } = await prisma.property.updateMany({ where: { agencyId: user.agencyId, ...(propertyId ? { id: propertyId } : { ...TRACKED, region: null }) }, data: { region: region.slug } });
  if (count) await recordAudit(user, { action: "property.region", summary: `Set the region to ${region.label} for ${count} ${count === 1 ? "property" : "properties"}`, ...(propertyId ? { targetType: "property", targetId: propertyId } : {}) });
  revalidatePath("/compliance", "layout");
  redirect(`${back}?region=${count}`);
}
