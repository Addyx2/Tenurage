import { recordAudit } from "@/lib/audit";
import { isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { toPounds } from "@/lib/pounds";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { londonDay } from "@/lib/time";

import { doneWord } from "./rules";
import { acceptDeal, closeDeal, completeDeal, recordDeal, setStep, type Result } from "./store";

// Offers as the office works them, from Disposition or by Swarmp: checks what
// was entered, does it, and keeps the audit trail.

/** Records an offer that has come in. */
export async function saveOffer(by: Actor, v: Record<string, string>): Promise<Saved> {
  const { agencyId } = by;
  if (!v.propertyId) return wrong("Choose the property.");
  const applicant = v.applicantId ? await prisma.applicant.findFirst({ where: { id: v.applicantId, agencyId } }) : null;
  if (v.applicantId && !applicant) return wrong("That applicant isn't there any more.");
  const name = applicant ? `${applicant.firstName} ${applicant.lastName}` : (v.name ?? "").slice(0, 120);
  if (!name) return wrong("Choose the applicant, or enter who made the offer.");
  if (v.phone && !toE164(v.phone)) return wrong("That phone number doesn't look right, e.g. 07700 900123");
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return wrong("That email address doesn't look right.");
  const amount = toPounds(v.amount ?? "");
  if (!amount) return wrong("Enter the offer in whole pounds.");
  if (!isDay(v.offeredOn ?? "") || v.offeredOn! > londonDay()) return wrong("Enter the day it came in, today or earlier.");
  const enquiry = v.enquiryId ? await prisma.enquiry.findFirst({ where: { id: v.enquiryId, agencyId }, select: { id: true } }) : null;
  const r = await recordDeal(agencyId, {
    propertyId: v.propertyId,
    applicantId: applicant?.id ?? null,
    name,
    phone: v.phone ? toE164(v.phone) : (applicant?.phone ?? null),
    email: v.email || applicant?.email || null,
    amount,
    conditions: (v.conditions ?? "").slice(0, 2000),
    offeredOn: toDate(v.offeredOn!)!,
    enquiryId: enquiry?.id ?? null,
    createdById: by.id,
  });
  if (!r.ok) return r;
  await recordAudit(by, { action: "deal.create", summary: `Recorded an offer of £${amount.toLocaleString("en-GB")}`, targetType: "deal", targetId: r.deal.id });
  return { ok: true, id: r.deal.id };
}

export const DEAL_MOVES = ["ACCEPT", "COMPLETE", "DECLINED", "WITHDRAWN"] as const;

/** Accept, decline, withdraw, fall through or complete, on the day given or today. */
export async function moveDeal(by: Actor, id: string, to: string, note = "", on?: string): Promise<Saved> {
  let r: Result;
  if (to === "ACCEPT") r = await acceptDeal(by.agencyId, id);
  else if (to === "COMPLETE") r = await completeDeal(by.agencyId, id, on || undefined);
  else if (to === "DECLINED" || to === "WITHDRAWN") r = await closeDeal(by.agencyId, id, to, note);
  else r = wrong("Reload the page and try again.");
  if (!r.ok) return r;
  const deal = await prisma.deal.findUniqueOrThrow({ where: { id }, include: { property: { select: { address: true } } } });
  const did = to === "ACCEPT" ? "Accepted an offer on" : to === "COMPLETE" ? `${doneWord(deal.market)}:` : deal.stage === "FALLEN_THROUGH" ? "An agreed offer fell through on" : "Closed an offer on";
  await recordAudit(by, { action: `deal.${to.toLowerCase()}`, summary: `${did} ${deal.property.address}`, targetType: "deal", targetId: id });
  return { ok: true, id };
}

/** The day the seller or landlord was told about the offer in writing. */
export async function recordTold(by: Actor, id: string, on: string): Promise<Saved> {
  if (!isDay(on) || on > londonDay()) return wrong("Enter the day you told them, today or earlier.");
  const { count } = await prisma.deal.updateMany({ where: { id, agencyId: by.agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } }, data: { toldOn: toDate(on) } });
  if (!count) return wrong("That offer has already moved on.");
  await recordAudit(by, { action: "deal.told", summary: "Passed an offer on", targetType: "deal", targetId: id });
  return { ok: true, id };
}

export async function tickStep(by: Actor, id: string, step: string, on: string | null): Promise<Saved> {
  const r = await setStep(by.agencyId, id, step, on);
  return r.ok ? { ok: true, id } : r;
}
