"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { dayLabel, isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { readAgreement, readLandlord, readMatter, readOwnership } from "@/lib/legals/owner-forms";
import { agreementLabel, MOST_OWNERS } from "@/lib/legals/owners";
import { archiveLandlord, endAgreement, saveAgreement, saveOwnership } from "@/lib/legals/owners-store";
import { londonDay } from "@/lib/time";

// The forms in Landlords, Ownerships, Agreements and Other. Tenancies and
// their notices are in ./actions.

function done(path: string, error?: string): never {
  revalidatePath("/legals", "layout");
  redirect(`${path}?${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

/** Adds a landlord or seller, or saves changes. From a property with no owner yet, they become its owner. */
export async function saveLandlordAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const read = readLandlord(values, londonDay());
  if (!read.data) return failed(prev, values, read.error);
  const id = values.recordId;
  if (id) {
    const { count } = await prisma.landlord.updateMany({ where: { id, agencyId: user.agencyId }, data: read.data });
    if (!count) return failed(prev, values, "They aren't there any more.");
    await recordAudit(user, { action: "landlord.update", summary: `Changed ${read.data.name}`, targetType: "landlord", targetId: id });
    done(`/legals/landlords/${id}`);
  }
  const l = await prisma.landlord.create({ data: { ...read.data, agencyId: user.agencyId, createdById: user.id } });
  await recordAudit(user, { action: "landlord.create", summary: `Added ${l.name}`, targetType: "landlord", targetId: l.id });
  const property = values.propertyId ? await prisma.property.findFirst({ where: { id: values.propertyId, agencyId: user.agencyId }, include: { ownership: { select: { id: true } } } }) : null;
  if (!property) done(`/legals/landlords/${l.id}`);
  // Someone already owns it, so who has which share is for the form to ask.
  if (property.ownership) redirect(`/legals/ownerships/${property.id}?owner=${l.id}#owners`);
  const own = readOwnership({}, [{ landlordId: l.id, share: "" }], londonDay());
  if (own.data) await saveOwnership(user.agencyId, property.id, own.data, own.owners);
  await recordAudit(user, { action: "ownership.save", summary: `Recorded ${l.name} as the owner of ${property.address}`, targetType: "property", targetId: property.id });
  done(`/legals/ownerships/${property.id}`);
}

export async function archiveLandlordAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.landlordId ?? "";
  if (v.archive === "1") {
    const r = await archiveLandlord(user.agencyId, id);
    if (!r.ok) done(`/legals/landlords/${id}`, r.error);
  } else {
    const { count } = await prisma.landlord.updateMany({ where: { id, agencyId: user.agencyId }, data: { archivedAt: null } });
    if (!count) redirect("/legals/landlords");
  }
  await recordAudit(user, { action: v.archive === "1" ? "landlord.archive" : "landlord.restore", summary: `${v.archive === "1" ? "Archived" : "Brought back"} a landlord`, targetType: "landlord", targetId: id });
  done(`/legals/landlords/${id}`);
}

/** Saves who owns a property and how. Its rows are owner0, share0, owner1 and so on. */
export async function saveOwnershipAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const rows = Array.from({ length: MOST_OWNERS }, (_, i) => ({ landlordId: values[`owner${i}`] ?? "", share: values[`share${i}`] ?? "" }));
  const read = readOwnership(values, rows, londonDay());
  if (!read.data) return failed(prev, values, read.error);
  const propertyId = values.propertyId ?? "";
  const r = await saveOwnership(user.agencyId, propertyId, read.data, read.owners);
  if (!r.ok) return failed(prev, values, r.error);
  await recordAudit(user, { action: "ownership.save", summary: "Changed who owns a property", targetType: "property", targetId: propertyId, metadata: { owners: read.owners } });
  done(`/legals/ownerships/${propertyId}`);
}

export async function saveAgreementAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const id = values.recordId || undefined;
  const property = await prisma.property.findFirst({ where: { id: values.propertyId ?? "", agencyId: user.agencyId } });
  if (!property) return failed(prev, values, "Choose the property.");
  const read = readAgreement(values, property.market, londonDay());
  if (!read.data) return failed(prev, values, read.error);
  const r = await saveAgreement(user.agencyId, { id, propertyId: property.id, landlordId: values.landlordId ?? "", createdById: user.id }, read.data);
  if (!r.ok) return failed(prev, values, r.error);
  await recordAudit(user, { action: id ? "agreement.update" : "agreement.create", summary: `${id ? "Changed" : "Added"} the ${agreementLabel(read.data.kind).toLowerCase()} agreement for ${property.address}`, targetType: "agreement", targetId: r.id });
  done(`/legals/agreements/${r.id}`);
}

/** The day an agreement ends, which can be ahead when notice has been given. Blank means it carries on. */
export async function endAgreementAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const a = await prisma.agreement.findFirst({ where: { id: v.agreementId ?? "", agencyId: user.agencyId }, include: { property: { select: { address: true } } } });
  if (!a) redirect("/legals/agreements");
  const path = `/legals/agreements/${a.id}`;
  const on = v.endedOn && isDay(v.endedOn) ? toDate(v.endedOn) : null;
  if (!on && v.carryOn !== "1") done(path, "Enter the last day.");
  const r = await endAgreement(user.agencyId, a.id, on);
  if (!r.ok) done(path, r.error);
  await recordAudit(user, { action: "agreement.end", summary: on ? `Ended the agreement for ${a.property.address} on ${dayLabel(v.endedOn!)}` : `The agreement for ${a.property.address} carries on`, targetType: "agreement", targetId: a.id });
  done(path);
}

export async function saveMatterAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const read = readMatter(values);
  if (!read.data) return failed(prev, values, read.error);
  const [property, landlord] = await Promise.all([
    values.propertyId ? prisma.property.findFirst({ where: { id: values.propertyId, agencyId: user.agencyId }, select: { id: true } }) : null,
    values.landlordId ? prisma.landlord.findFirst({ where: { id: values.landlordId, agencyId: user.agencyId }, select: { id: true } }) : null,
  ]);
  const data = { ...read.data, propertyId: property?.id ?? null, landlordId: landlord?.id ?? null };
  let id = values.recordId ?? "";
  if (id) {
    const { count } = await prisma.legalMatter.updateMany({ where: { id, agencyId: user.agencyId }, data });
    if (!count) return failed(prev, values, "That record isn't there any more.");
  } else id = (await prisma.legalMatter.create({ data: { ...data, agencyId: user.agencyId, createdById: user.id } })).id;
  await recordAudit(user, { action: values.recordId ? "matter.update" : "matter.create", summary: `${values.recordId ? "Changed" : "Added"} ${data.title}`, targetType: "matter", targetId: id });
  done(`/legals/other/${id}`);
}

export async function closeMatterAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.matterId ?? "";
  const close = v.close === "1";
  const { count } = await prisma.legalMatter.updateMany({ where: { id, agencyId: user.agencyId }, data: { closedOn: close ? toDate(londonDay()) : null } });
  if (!count) redirect("/legals/other");
  await recordAudit(user, { action: close ? "matter.close" : "matter.reopen", summary: `${close ? "Closed" : "Reopened"} a legal record`, targetType: "matter", targetId: id });
  done(`/legals/other/${id}`);
}
