import type { Deal, Prisma } from "@prisma/client";

import { isDay } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { setPropertyStatus } from "@/lib/linkbot/campaign";
import { londonDay } from "@/lib/time";

import { doneWord, offerProblem, stepsDone, stepsFor } from "./rules";

export type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });
const GONE = "That offer has already moved on.";

/** A deal as the rules read it: days as strings, steps as a map. */
export const dealFacts = (d: Deal) => ({ market: d.market, stage: d.stage, offeredOn: day(d.offeredOn)!, toldOn: day(d.toldOn), steps: stepsDone(d.steps) });

/** An applicant's stage follows their offers: agreed, offer, or back to their viewings. */
async function syncApplicant(agencyId: string, applicantId: string | null) {
  if (!applicantId) return;
  const deals = await prisma.deal.findMany({ where: { agencyId, applicantId, stage: { in: ["OFFERED", "ACCEPTED", "COMPLETED"] } }, select: { stage: true } });
  const offerStage = deals.some((d) => d.stage !== "OFFERED") ? "AGREED" : deals.length ? "OFFER" : null;
  await prisma.applicant.updateMany({ where: { id: applicantId, agencyId }, data: { offerStage } });
}

export async function recordDeal(agencyId: string, data: Omit<Prisma.DealUncheckedCreateInput, "agencyId" | "market" | "stage" | "steps">): Promise<{ ok: true; deal: Deal } | { ok: false; error: string }> {
  const property = await prisma.property.findFirst({ where: { id: data.propertyId, agencyId } });
  if (!property) return { ok: false, error: "Choose the property." };
  const problem = offerProblem(property.market, data.amount, property.price);
  if (problem) return { ok: false, error: problem };
  if (data.applicantId && !(await prisma.applicant.count({ where: { id: data.applicantId, agencyId } }))) return { ok: false, error: "That applicant isn't there any more." };
  const deal = await prisma.deal.create({ data: { ...data, agencyId, market: property.market } });
  await syncApplicant(agencyId, deal.applicantId);
  return { ok: true, deal };
}

/**
 * Takes an offer: the property comes off the market. One at a time for each
 * property, so the row is locked while it's checked. Other offers stay in,
 * in case this one falls through.
 */
export async function acceptDeal(agencyId: string, id: string): Promise<Result> {
  const r = await prisma.$transaction(async (tx) => {
    const deal = await tx.deal.findFirst({ where: { id, agencyId, stage: "OFFERED" } });
    if (!deal) return no(GONE);
    await tx.$queryRaw`SELECT 1 FROM "Property" WHERE "id" = ${deal.propertyId} FOR UPDATE`;
    const property = await tx.property.findUniqueOrThrow({ where: { id: deal.propertyId } });
    if (await tx.deal.count({ where: { propertyId: deal.propertyId, stage: "ACCEPTED" } })) return no("Another offer on this property is already agreed.");
    const problem = offerProblem(deal.market, deal.amount, property.price);
    if (problem) return no(problem);
    const moved = await tx.deal.updateMany({ where: { id, stage: "OFFERED" }, data: { stage: "ACCEPTED", acceptedOn: toDate(londonDay()) } });
    return moved.count ? { ok: true as const, deal } : no(GONE);
  });
  if (!r.ok) return r;
  if ("deal" in r) {
    await setPropertyStatus(agencyId, r.deal.propertyId, r.deal.market === "SALE" ? "UNDER_OFFER" : "LET_AGREED");
    await syncApplicant(agencyId, r.deal.applicantId);
  }
  return { ok: true };
}

/** Ends an offer without a move. An agreed one that falls through puts the property back on the market. */
export async function closeDeal(agencyId: string, id: string, how: "DECLINED" | "WITHDRAWN", note: string): Promise<Result> {
  const deal = await prisma.deal.findFirst({ where: { id, agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } } });
  if (!deal) return no(GONE);
  const agreed = deal.stage === "ACCEPTED";
  const moved = await prisma.deal.updateMany({ where: { id, stage: deal.stage }, data: { stage: agreed ? "FALLEN_THROUGH" : how, closedOn: toDate(londonDay()), closedNote: note.slice(0, 500) } });
  if (!moved.count) return no(GONE);
  if (agreed) {
    // Only if it's still where agreeing put it: someone may have withdrawn it since.
    const held = await prisma.property.count({ where: { id: deal.propertyId, agencyId, status: { in: ["UNDER_OFFER", "LET_AGREED"] } } });
    if (held) await setPropertyStatus(agencyId, deal.propertyId, "AVAILABLE");
  }
  await syncApplicant(agencyId, deal.applicantId);
  return { ok: true };
}

/** Sold, or let, on the day given. Whatever steps are left are for the office to judge. */
export async function completeDeal(agencyId: string, id: string, on = londonDay()): Promise<Result> {
  const deal = await prisma.deal.findFirst({ where: { id, agencyId, stage: "ACCEPTED" } });
  if (!deal) return no(GONE);
  if (!isDay(on) || on > londonDay()) return no("Enter the day it happened, today or earlier.");
  if (on < day(deal.offeredOn)!) return no("That's before the offer came in.");
  const today = toDate(londonDay());
  // One recorded late was agreed no later than the day it finished.
  const agreedLate = deal.acceptedOn && day(deal.acceptedOn)! > on;
  const moved = await prisma.deal.updateMany({ where: { id, stage: "ACCEPTED" }, data: { stage: "COMPLETED", closedOn: toDate(on), ...(agreedLate ? { acceptedOn: toDate(on) } : {}) } });
  if (!moved.count) return no(GONE);
  await prisma.deal.updateMany({ where: { agencyId, propertyId: deal.propertyId, stage: "OFFERED" }, data: { stage: "DECLINED", closedOn: today, closedNote: `${doneWord(deal.market)} to someone else` } });
  await setPropertyStatus(agencyId, deal.propertyId, deal.market === "SALE" ? "SOLD" : "LET");
  const others = await prisma.deal.findMany({ where: { agencyId, propertyId: deal.propertyId, applicantId: { not: null } }, select: { applicantId: true }, distinct: ["applicantId"] });
  for (const o of others) await syncApplicant(agencyId, o.applicantId);
  return { ok: true };
}

/** Ticks a step on the day it was done, or unticks it. One statement, so two people ticking at once both count. */
export async function setStep(agencyId: string, id: string, key: string, on: string | null): Promise<Result> {
  const deal = await prisma.deal.findFirst({ where: { id, agencyId, stage: "ACCEPTED" }, select: { market: true } });
  if (!deal || !stepsFor(deal.market).some((s) => s.key === key)) return no(GONE);
  if (on) await prisma.$executeRaw`UPDATE "Deal" SET "steps" = "steps" || jsonb_build_object(${key}::text, ${on}::text), "updatedAt" = NOW() WHERE "id" = ${id}`;
  else await prisma.$executeRaw`UPDATE "Deal" SET "steps" = "steps" - ${key}::text, "updatedAt" = NOW() WHERE "id" = ${id}`;
  return { ok: true };
}
