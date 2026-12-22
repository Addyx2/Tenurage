"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { readNotice, readTenancy } from "@/lib/legals/forms";
import { NOTICE_KINDS } from "@/lib/legals/rules";
import { endTenancyIn, finishNotice, tenancyFacts } from "@/lib/legals/store";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { londonDay } from "@/lib/time";

/** Adds a tenancy, or saves changes to one when the form has its id. */
export async function saveTenancyAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const today = londonDay();
  const read = readTenancy(values, today);
  if ("error" in read) return failed(prev, values, read.error);
  const id = values.recordId;
  if (id) {
    const { count } = await prisma.tenancy.updateMany({ where: { id, agencyId: user.agencyId }, data: read.data });
    if (!count) return failed(prev, values, "That tenancy isn't there any more.");
    await recordAudit(user, { action: "tenancy.update", summary: `Changed the tenancy of ${read.data.tenants}`, targetType: "tenancy", targetId: id });
    redirect(`/legals/${id}?saved=1`);
  }
  const property = await prisma.property.findFirst({ where: { id: values.propertyId ?? "", agencyId: user.agencyId, market: "LET" } });
  if (!property) return failed(prev, values, "Choose the property.");
  const deal = values.dealId ? await prisma.deal.findFirst({ where: { id: values.dealId, agencyId: user.agencyId, propertyId: property.id, market: "LET", tenancy: null }, select: { id: true } }) : null;
  const tenancy = await prisma.tenancy.create({ data: { ...read.data, agencyId: user.agencyId, propertyId: property.id, dealId: deal?.id, createdById: user.id } });
  // The property's status follows, unless this tenancy is only for the record.
  const { startOn, endOn } = tenancyFacts(tenancy);
  if (!(endOn && endOn < today) && property.status !== "LET") await setPropertyStatus(user.agencyId, property.id, startOn <= today ? "LET" : "LET_AGREED");
  await recordAudit(user, { action: "tenancy.create", summary: `Added a tenancy at ${property.address}`, targetType: "tenancy", targetId: tenancy.id });
  redirect(`/legals/${tenancy.id}?saved=1`);
}

const DATES = { rightToRent: "rightToRentOn", terms: "termsOn", protect: "protectedOn", depositInfo: "depositInfoOn" } as const;

function back(id: string, error?: string): never {
  revalidatePath("/legals", "layout");
  redirect(`/legals/${id}?${error ? `error=${encodeURIComponent(error)}` : "saved=1"}`);
}

/** Records the day one piece of paperwork was done. */
export async function recordDateAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.tenancyId ?? "";
  const field = Object.hasOwn(DATES, v.item ?? "") ? DATES[v.item as keyof typeof DATES] : null;
  if (!field) back(id, "Reload the page and try again.");
  const on = /^\d{4}-\d{2}-\d{2}$/.test(v.on ?? "") ? toDate(v.on ?? null) : null;
  if (!on || Number.isNaN(on.getTime()) || v.on! > londonDay()) back(id, "Enter the day it was done, today or earlier.");
  // A new right to rent check may bring a new end date, which the full form asks for.
  const { count } = await prisma.tenancy.updateMany({ where: { id, agencyId: user.agencyId }, data: { [field]: on } });
  if (count) await recordAudit(user, { action: "tenancy.record", summary: `Recorded ${v.item} on ${v.on}`, targetType: "tenancy", targetId: id });
  back(id);
}

/** Keeps a notice that has been given, once its dates add up. */
export async function saveNoticeAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values: Record<string, string> = { ...formValues(form), grounds: form.getAll("grounds").map(String).join(",") };
  const tenancy = await prisma.tenancy.findFirst({ where: { id: values.tenancyId ?? "", agencyId: user.agencyId } });
  if (!tenancy) return failed(prev, values, "That tenancy isn't there any more.");
  const read = readNotice(values, tenancyFacts(tenancy), londonDay());
  if ("error" in read) return failed(prev, values, read.error);
  if (read.data.kind === "RENT" && (await prisma.legalNotice.count({ where: { tenancyId: tenancy.id, kind: "RENT", status: "OPEN" } }))) return failed(prev, values, "There's already a rent increase on its way. Withdraw it first.");
  const n = await prisma.legalNotice.create({ data: { ...read.data, agencyId: user.agencyId, tenancyId: tenancy.id, createdById: user.id } });
  await recordAudit(user, { action: "notice.create", summary: `Recorded ${NOTICE_KINDS[read.data.kind].label.toLowerCase()} for ${tenancy.tenants}`, targetType: "notice", targetId: n.id, metadata: JSON.parse(JSON.stringify(read.data)) });
  revalidatePath("/legals", "layout");
  redirect(`/legals/${tenancy.id}?saved=1#notices`);
}

/** Confirms a notice took effect, or withdraws it. */
export async function closeNoticeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const n = await prisma.legalNotice.findFirst({ where: { id: v.noticeId ?? "", agencyId: user.agencyId } });
  if (!n) redirect("/legals");
  const done = v.to === "DONE";
  const ok = done ? await finishNotice(user.agencyId, n.id) : (await prisma.legalNotice.updateMany({ where: { id: n.id, status: "OPEN" }, data: { status: "WITHDRAWN" } })).count > 0;
  if (!ok) back(n.tenancyId, done ? "It hasn't taken effect yet." : "That notice is already closed.");
  await recordAudit(user, { action: done ? "notice.done" : "notice.withdraw", summary: `${done ? "Confirmed" : "Withdrew"} a notice`, targetType: "notice", targetId: n.id });
  back(n.tenancyId);
}

/** The day the tenancy ended. The property's status is left for the office to change. */
export async function endTenancyAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const t = await prisma.tenancy.findFirst({ where: { id: v.tenancyId ?? "", agencyId: user.agencyId } });
  if (!t) redirect("/legals");
  const endOn = /^\d{4}-\d{2}-\d{2}$/.test(v.endOn ?? "") ? toDate(v.endOn!) : null;
  if (!endOn || Number.isNaN(endOn.getTime()) || endOn < t.startOn) back(t.id, "Enter the last day, on or after it started.");
  if (v.endOn! > londonDay()) back(t.id, "That day hasn't come yet. If the tenant is leaving, record their notice instead.");
  await prisma.$transaction((tx) => endTenancyIn(tx, t.id, endOn));
  await recordAudit(user, { action: "tenancy.end", summary: `Ended the tenancy of ${t.tenants} on ${dayLabel(v.endOn!)}`, targetType: "tenancy", targetId: t.id });
  back(t.id);
}
