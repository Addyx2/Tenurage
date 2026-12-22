"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { isKind, KINDS } from "@/lib/compliance";
import { saveRecord, setRegion } from "@/lib/compliance-save";
import { hrefFor } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";

export interface RecordState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** Adds a certificate, licence, test or membership. Earlier ones stay as history. */
export async function saveRecordAction(prev: RecordState, form: FormData): Promise<RecordState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]));
  const r = await saveRecord(user, values);
  if (!r.ok) return { error: r.error, values, attempt: (prev.attempt ?? 0) + 1 };
  revalidatePath("/compliance", "layout");
  redirect(`${hrefFor(r.kind, r.propertyId)}?saved=1`);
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
  const propertyId = String(form.get("propertyId") ?? "");
  const back = propertyId ? hrefFor("register", propertyId) : "/compliance/register";
  const count = await setRegion(user, String(form.get("region") ?? ""), propertyId || null);
  if (count === null) redirect(back);
  revalidatePath("/compliance", "layout");
  redirect(`${back}?region=${count}`);
}
