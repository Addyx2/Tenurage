import { recordAudit } from "@/lib/audit";
import { dayLabel, isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";

import { readNotice, readTenancy } from "./forms";
import { NOTICE_KINDS } from "./rules";
import { endTenancyIn, finishNotice, tenancyFacts } from "./store";

// Everything done to a tenancy and its notices, from Legals or by Swarmp.

type Values = Record<string, string>;
const GONE = "That tenancy isn't there any more.";

/** Adds a tenancy, or saves changes to one when the values have its recordId. */
export async function saveTenancy(by: Actor, values: Values): Promise<Saved> {
  const { agencyId } = by;
  const today = londonDay();
  const read = readTenancy(values, today);
  if (!read.data) return wrong(read.error);
  const id = values.recordId;
  if (id) {
    const { count } = await prisma.tenancy.updateMany({ where: { id, agencyId }, data: read.data });
    if (!count) return wrong(GONE);
    await recordAudit(by, { action: "tenancy.update", summary: `Changed the tenancy of ${read.data.tenants}`, targetType: "tenancy", targetId: id });
    return { ok: true, id };
  }
  const property = await prisma.property.findFirst({ where: { id: values.propertyId ?? "", agencyId, market: "LET" } });
  if (!property) return wrong("Choose the property.");
  const deal = values.dealId ? await prisma.deal.findFirst({ where: { id: values.dealId, agencyId, propertyId: property.id, market: "LET", tenancy: null }, select: { id: true } }) : null;
  const tenancy = await prisma.tenancy.create({ data: { ...read.data, agencyId, propertyId: property.id, dealId: deal?.id, createdById: by.id } });
  // The property's status follows, unless this tenancy is only for the record.
  const { startOn, endOn } = tenancyFacts(tenancy);
  if (!(endOn && endOn < today) && property.status !== "LET") await setPropertyStatus(agencyId, property.id, startOn <= today ? "LET" : "LET_AGREED");
  await recordAudit(by, { action: "tenancy.create", summary: `Added a tenancy at ${property.address}`, targetType: "tenancy", targetId: tenancy.id });
  return { ok: true, id: tenancy.id };
}

const DATES = { rightToRent: "rightToRentOn", terms: "termsOn", protect: "protectedOn", depositInfo: "depositInfoOn" } as const;

/** Records the day one piece of paperwork was done. */
export async function recordPaperwork(by: Actor, id: string, item: string, on: string): Promise<Saved> {
  const field = Object.hasOwn(DATES, item) ? DATES[item as keyof typeof DATES] : null;
  if (!field) return wrong("Reload the page and try again.");
  if (!isDay(on) || on > londonDay()) return wrong("Enter the day it was done, today or earlier.");
  // A new right to rent check may bring a new end date, which the full form asks for.
  const { count } = await prisma.tenancy.updateMany({ where: { id, agencyId: by.agencyId }, data: { [field]: toDate(on) } });
  if (!count) return wrong(GONE);
  await recordAudit(by, { action: "tenancy.record", summary: `Recorded ${item} on ${on}`, targetType: "tenancy", targetId: id });
  return { ok: true, id };
}

/** Keeps a notice that has been given, once its dates add up. */
export async function saveNotice(by: Actor, values: Values): Promise<Saved> {
  const tenancy = await prisma.tenancy.findFirst({ where: { id: values.tenancyId ?? "", agencyId: by.agencyId } });
  if (!tenancy) return wrong(GONE);
  const read = readNotice(values, tenancyFacts(tenancy), londonDay());
  if (!read.data) return wrong(read.error);
  if (read.data.kind === "RENT" && (await prisma.legalNotice.count({ where: { tenancyId: tenancy.id, kind: "RENT", status: "OPEN" } }))) return wrong("There's already a rent increase on its way. Withdraw it first.");
  const n = await prisma.legalNotice.create({ data: { ...read.data, agencyId: by.agencyId, tenancyId: tenancy.id, createdById: by.id } });
  await recordAudit(by, { action: "notice.create", summary: `Recorded ${NOTICE_KINDS[read.data.kind].label.toLowerCase()} for ${tenancy.tenants}`, targetType: "notice", targetId: n.id, metadata: JSON.parse(JSON.stringify(read.data)) });
  return { ok: true, id: n.id };
}

/** Confirms a notice took effect, or withdraws it. */
export async function closeNotice(by: Actor, id: string, confirmed: boolean): Promise<Saved> {
  const n = await prisma.legalNotice.findFirst({ where: { id, agencyId: by.agencyId } });
  if (!n) return wrong("That notice isn't there any more.");
  const ok = confirmed ? await finishNotice(by.agencyId, n.id) : (await prisma.legalNotice.updateMany({ where: { id: n.id, status: "OPEN" }, data: { status: "WITHDRAWN" } })).count > 0;
  if (!ok) return wrong(confirmed ? "It hasn't taken effect yet." : "That notice is already closed.");
  await recordAudit(by, { action: confirmed ? "notice.done" : "notice.withdraw", summary: `${confirmed ? "Confirmed" : "Withdrew"} a notice`, targetType: "notice", targetId: n.id });
  return { ok: true, id: n.id };
}

/** The day the tenancy ended. The property's status is left for the office to change. */
export async function endTenancy(by: Actor, id: string, endOn: string): Promise<Saved> {
  const t = await prisma.tenancy.findFirst({ where: { id, agencyId: by.agencyId } });
  if (!t) return wrong(GONE);
  const last = isDay(endOn) ? toDate(endOn) : null;
  if (!last || last < t.startOn) return wrong("Enter the last day, on or after it started.");
  if (endOn > londonDay()) return wrong("That day hasn't come yet. If the tenant is leaving, record their notice instead.");
  await prisma.$transaction((tx) => endTenancyIn(tx, t.id, last));
  await recordAudit(by, { action: "tenancy.end", summary: `Ended the tenancy of ${t.tenants} on ${dayLabel(endOn)}`, targetType: "tenancy", targetId: t.id });
  return { ok: true, id: t.id };
}
