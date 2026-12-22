import type { Tool } from "@/lib/ai";
import { prisma } from "@/lib/db";
import { linkedTo, madeRecords } from "@/lib/disposition/records-store";
import { nextOn, stageInfo, STEPS, stepsDone, stepsFor } from "@/lib/disposition/rules";
import { DEAL_MOVES, moveDeal, recordTold, saveOffer, tickStep } from "@/lib/disposition/save";
import { dealFacts } from "@/lib/disposition/store";
import { money } from "@/lib/matching";
import { bool, date, id, int, oneOf, optional, shape, str } from "@/lib/schema";
import { londonDay } from "@/lib/time";

import { asValues, dayWords, from, type Change, type OfficeCtx } from "../action";
import { addressOf, applicantName } from "./common";

const href = (x: string) => `/disposition/${x}`;
const find = (agencyId: string, offerId: unknown) => prisma.deal.findFirst({ where: { id: String(offerId), agencyId }, include: { property: { select: { address: true } } } });
const line = async (agencyId: string, offerId: unknown) => {
  const d = await find(agencyId, offerId);
  return d && `${d.name}'s offer of ${money(d.amount, d.market)} on ${d.property.address}`;
};
const stepKeys = [...new Set([...STEPS.LET, ...STEPS.SALE].map((s) => s.key))] as [string, ...string[]];
const MOVE: Record<string, string> = { ACCEPT: "accept", COMPLETE: "complete", DECLINED: "decline", WITHDRAWN: "withdraw" };

export const dispositionReads: Record<string, Tool<OfficeCtx>> = {
  offers: {
    description: "Offers in Disposition, for sale and to let: open ones by default, with what's next on each.",
    input: shape({ propertyId: optional(id("Only on this property")), closed: optional(bool("Show finished ones instead")) }),
    run: async ({ propertyId, closed }, ctx) => {
      const open = ["OFFERED", "ACCEPTED"];
      const rows = await prisma.deal.findMany({ where: { agencyId: ctx.agencyId, stage: closed ? { notIn: open } : { in: open }, ...(propertyId ? { propertyId: String(propertyId) } : {}) }, include: { property: { select: { address: true } } }, orderBy: { offeredOn: "desc" }, take: 50 });
      return rows.map((d) => ({ offerId: d.id, from: d.name, address: d.property.address, amount: money(d.amount, d.market), stage: stageInfo(d.stage).label, next: nextOn(dealFacts(d), londonDay())?.label }));
    },
  },
  sales_and_lettings: {
    description: "Sales or lettings made, newest first, with their dates and the docs, walkthroughs and agreements that go with each. Lettings include tenancies added without an offer.",
    input: shape({ market: oneOf(["SALE", "LET"], "Sales or lettings"), propertyId: optional(id("Only on this property")) }),
    run: async ({ market, propertyId }, ctx) => {
      const records = (await madeRecords(ctx.agencyId, market === "SALE" ? "SALE" : "LET", propertyId ? [String(propertyId)] : undefined)).slice(0, 30);
      const linked = await linkedTo(ctx.agencyId, records);
      return records.map((r) => {
        const { docs, walkthroughs, tenancy, terms, owners } = linked.get(r.id)!;
        const brief = (l: { label: string; href: string; day: string | null }) => ({ what: l.label, page: l.href, on: l.day });
        return { offerId: r.dealId, tenancyId: tenancy?.key, propertyId: r.property.id, address: r.property.address, to: r.who, amount: money(r.amount, r.market), page: r.href, dates: Object.fromEntries(r.dates.map((d) => [d.label, d.day])), owners: owners.map((o) => o.label), ownerAgreement: terms ? brief(terms) : null, docs: docs.slice(0, 10).map(brief), walkthroughs: walkthroughs.slice(0, 10).map(brief) };
      });
    },
  },
  offer: {
    description: "One offer in full, with the steps done and left.",
    input: shape({ offerId: id("Offer id") }),
    run: async ({ offerId }, ctx) => {
      const d = await find(ctx.agencyId, offerId);
      if (!d) return { error: "Not found" };
      const f = dealFacts(d);
      const did = stepsDone(d.steps);
      return { from: d.name, phone: d.phone, email: d.email, applicantId: d.applicantId, propertyId: d.propertyId, address: d.property.address, amount: money(d.amount, d.market), conditions: d.conditions, stage: stageInfo(d.stage).label, offeredOn: f.offeredOn, ownerToldOn: f.toldOn, next: nextOn(f, londonDay())?.label, steps: stepsFor(d.market).map((s) => ({ step: s.key, what: s.label, done: did[s.key] ?? null })) };
    },
  },
};

export const dispositionChanges: Record<string, Change> = {
  record_offer: {
    description: "Record an offer that has come in on a property, from an applicant or someone else.",
    input: shape({ propertyId: id("Property id"), amount: int("The offer in pounds: the price, or the monthly rent", 1, 100_000_000), applicantId: optional(id("Applicant id, if they're one")), name: optional(str("Who offered, if they aren't an applicant", 120)), phone: optional(str("Their phone number", 30)), email: optional(str("Their email", 120)), conditions: optional(str("Chain, mortgage, move date, pets", 2000)), offeredOn: optional(date("The day it came in, default today")), enquiryId: optional(id("The enquiry it came from")) }),
    logged: true,
    describe: async (i, ctx) => {
      const [address, who] = await Promise.all([addressOf(ctx.agencyId, i.propertyId), applicantName(ctx.agencyId, i.applicantId)]);
      if (!address || (i.applicantId && !who)) return null;
      return `record an offer of £${Number(i.amount).toLocaleString("en-GB")} from ${who ?? i.name} on ${address}${i.conditions ? ` (${i.conditions})` : ""}`;
    },
    run: async (i, ctx) => from(await saveOffer(ctx.user, { offeredOn: londonDay(), ...asValues(i) }), "Recorded in Disposition.", href),
  },
  move_offer: {
    description: "Accept, complete, decline or withdraw an offer. Accepting takes the property off the market; completing marks it sold or let. Accept only when the office says the seller or landlord has agreed.",
    input: shape({ offerId: id("Offer id"), to: oneOf(DEAL_MOVES, "What happens to it"), note: optional(str("Why, when it's declined or withdrawn", 500)), on: optional(date("COMPLETE: the day it completed or they moved in, default today")) }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.offerId);
      return what && `${MOVE[String(i.to)]} ${what}${i.to === "COMPLETE" && i.on ? ` on ${dayWords(i.on)}` : ""}${i.note ? `: "${i.note}"` : ""}`;
    },
    run: async (i, ctx) => from(await moveDeal(ctx.user, String(i.offerId), String(i.to), String(i.note ?? ""), i.on ? String(i.on) : undefined), "Done.", href),
  },
  record_owner_told: {
    description: "Record the day the seller or landlord was told about an offer in writing.",
    input: shape({ offerId: id("Offer id"), on: date("The day they were told") }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.offerId);
      return what && `record that the owner was told about ${what} on ${dayWords(i.on)}`;
    },
    run: async (i, ctx) => from(await recordTold(ctx.user, String(i.offerId), String(i.on)), "Recorded.", href),
  },
  tick_offer_step: {
    description: "Tick or untick a step on an agreed offer, such as references back or contracts exchanged. Only when the office says it's done.",
    input: shape({ offerId: id("Offer id"), step: oneOf(stepKeys, "The step, from offer"), done: bool("True when it's done") }),
    describe: async (i, ctx) => {
      const d = await find(ctx.agencyId, i.offerId);
      const step = d && stepsFor(d.market).find((s) => s.key === i.step);
      return d && step ? `${i.done ? "tick" : "untick"} "${step.label}" on ${d.name}'s offer on ${d.property.address}` : null;
    },
    run: async (i, ctx) => from(await tickStep(ctx.user, String(i.offerId), String(i.step), i.done ? londonDay() : null), "Done.", href),
  },
};
