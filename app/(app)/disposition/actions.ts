"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { doneWord } from "@/lib/disposition/rules";
import { acceptDeal, closeDeal, completeDeal, recordDeal, setStep, type Result } from "@/lib/disposition/store";
import { failed, formValues, type FormState } from "@/lib/form-state";
import { toE164 } from "@/lib/integrations/phone";
import { toPounds } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

export async function recordOfferAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const v = formValues(form);
  const fail = (error: string) => failed(prev, v, error);
  if (!v.propertyId) return fail("Choose the property.");
  const applicant = v.applicantId ? await prisma.applicant.findFirst({ where: { id: v.applicantId, agencyId: user.agencyId } }) : null;
  if (v.applicantId && !applicant) return fail("That applicant isn't there any more.");
  const name = applicant ? `${applicant.firstName} ${applicant.lastName}` : (v.name ?? "").slice(0, 120);
  if (!name) return fail("Choose the applicant, or enter who made the offer.");
  if (v.phone && !toE164(v.phone)) return fail("That phone number doesn't look right, e.g. 07700 900123");
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return fail("That email address doesn't look right.");
  const amount = toPounds(v.amount ?? "");
  if (!amount) return fail("Enter the offer in whole pounds.");
  if (!isDay(v.offeredOn ?? "") || v.offeredOn! > londonDay()) return fail("Enter the day it came in, today or earlier.");
  const enquiry = v.enquiryId ? await prisma.enquiry.findFirst({ where: { id: v.enquiryId, agencyId: user.agencyId }, select: { id: true } }) : null;
  const r = await recordDeal(user.agencyId, {
    propertyId: v.propertyId,
    applicantId: applicant?.id ?? null,
    name,
    phone: v.phone ? toE164(v.phone) : (applicant?.phone ?? null),
    email: v.email || applicant?.email || null,
    amount,
    conditions: (v.conditions ?? "").slice(0, 2000),
    offeredOn: toDate(v.offeredOn!)!,
    enquiryId: enquiry?.id ?? null,
    createdById: user.id,
  });
  if (!r.ok) return fail(r.error);
  await recordAudit(user, { action: "deal.create", summary: `Recorded an offer of £${amount.toLocaleString("en-GB")}`, targetType: "deal", targetId: r.deal.id });
  redirect(`/disposition/${r.deal.id}`);
}

function back(id: string, r?: Result): never {
  revalidatePath("/disposition", "layout");
  redirect(`/disposition/${id}${r && !r.ok ? `?error=${encodeURIComponent(r.error)}` : ""}`);
}

/** Accept, decline, withdraw, fall through or complete: the button says which. */
export async function moveDealAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.dealId ?? "";
  const to = v.to ?? "";
  let r: Result;
  if (to === "ACCEPT") r = await acceptDeal(user.agencyId, id);
  else if (to === "COMPLETE") r = await completeDeal(user.agencyId, id);
  else if (to === "DECLINED" || to === "WITHDRAWN") r = await closeDeal(user.agencyId, id, to, v.note ?? "");
  else r = { ok: false, error: "Reload the page and try again." };
  if (r.ok) {
    const deal = await prisma.deal.findUniqueOrThrow({ where: { id }, include: { property: { select: { address: true } } } });
    const did = to === "ACCEPT" ? "Accepted an offer on" : to === "COMPLETE" ? `${doneWord(deal.market)}:` : deal.stage === "FALLEN_THROUGH" ? "An agreed offer fell through on" : `Closed an offer on`;
    await recordAudit(user, { action: `deal.${to.toLowerCase()}`, summary: `${did} ${deal.property.address}`, targetType: "deal", targetId: id });
    revalidatePath("/properties", "layout");
  }
  back(id, r);
}

/** The day the seller or landlord was told about the offer in writing. */
export async function toldAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.dealId ?? "";
  if (!isDay(v.toldOn ?? "") || v.toldOn! > londonDay()) back(id, { ok: false, error: "Enter the day you told them, today or earlier." });
  const { count } = await prisma.deal.updateMany({ where: { id, agencyId: user.agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } }, data: { toldOn: toDate(v.toldOn!) } });
  if (count) await recordAudit(user, { action: "deal.told", summary: "Passed an offer on", targetType: "deal", targetId: id });
  back(id);
}

export async function stepAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const v = formValues(form);
  const id = v.dealId ?? "";
  back(id, await setStep(user.agencyId, id, v.step ?? "", v.done === "1" ? londonDay() : null));
}
