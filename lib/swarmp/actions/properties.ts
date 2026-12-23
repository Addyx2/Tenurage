import type { Tool } from "@/lib/ai";
import { complianceItems } from "@/lib/compliance-store";
import { KINDS } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { setPropertyStatus, slotLabel } from "@/lib/linkbot/campaign";
import { noRoomBack } from "@/lib/plans/usage";
import { listingGaps } from "@/lib/listings";
import { matches, money } from "@/lib/matching";
import { saveProperty } from "@/lib/properties";
import { id, int, oneOf, optional, shape, str } from "@/lib/schema";

import { asValues, details, done, from, over, refused, type Change, type OfficeCtx } from "../action";
import { addressOf } from "./common";

const statusWords = ["AVAILABLE", "UNDER_OFFER", "LET_AGREED", "SOLD", "LET", "WITHDRAWN"] as const;
const kinds = ["house", "flat", "bungalow", "other"] as const;
const words = { summary: optional(str("The description", 2000)), features: optional(str("Key features, comma separated", 1000)) };

export const propertyReads: Record<string, Tool<OfficeCtx>> = {
  property: {
    description: "One property: details, its viewing slots (open and booked) with their ids, open repairs, offers, tenancy, compliance and how many applicants match it.",
    input: shape({ propertyId: id("Property id") }),
    run: async ({ propertyId }, ctx) => {
      const p = await prisma.property.findFirst({
        where: { id: String(propertyId), agencyId: ctx.agencyId },
        include: { viewings: { where: { startAt: { gte: new Date() }, status: { in: ["OPEN", "BOOKED"] } }, include: { applicant: true }, orderBy: { startAt: "asc" } }, repairs: { where: { status: "OPEN" } }, deals: { where: { stage: { in: ["OFFERED", "ACCEPTED"] } } }, tenancies: { orderBy: { startOn: "desc" }, take: 2 } },
      });
      if (!p) return { error: "Not found" };
      const [applicants, campaign, compliance] = await Promise.all([
        prisma.applicant.findMany({ where: { agencyId: ctx.agencyId, status: "ACTIVE", market: p.market } }),
        prisma.viewingCampaign.findFirst({ where: { propertyId: p.id, status: "RUNNING" } }),
        complianceItems(ctx.agencyId, p.id),
      ]);
      return {
        address: p.address,
        postcode: p.postcode,
        for: p.market === "SALE" ? "sale" : "let",
        price: money(p.price, p.market),
        kind: p.kind,
        bedrooms: p.bedrooms,
        status: p.status,
        summary: p.summary,
        features: p.features,
        photos: p.photos.length,
        slots: p.viewings.map((v) => ({ viewingId: v.id, when: slotLabel(v.startAt), status: v.status, who: v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName}` : null })),
        openRepairs: p.repairs.map((r) => ({ repairId: r.id, title: r.title, urgency: r.urgency })),
        openOffers: p.deals.map((d) => ({ offerId: d.id, from: d.name, amount: money(d.amount, d.market), stage: d.stage })),
        tenancies: p.tenancies.map((t) => ({ tenancyId: t.id, tenants: t.tenants, starts: t.startOn.toISOString().slice(0, 10), ends: t.endOn?.toISOString().slice(0, 10) ?? null })),
        compliance: compliance.map((c) => ({ kind: c.kind, what: KINDS[c.kind].label, state: c.status.state, status: c.status.label })),
        matchingApplicants: matches(p, applicants).length,
        swarmpPushFilling: !!campaign,
      };
    },
  },
  properties: {
    description: "Every property the agency has, for sale and to let, whether it's in Properties (looked after) or Listings (offered out), optionally by status or market, with what each advert still lacks (photos, description, features) and how many open and booked viewings are ahead.",
    input: shape({ status: optional(oneOf(statusWords, "Only this status")), market: optional(oneOf(["SALE", "LET"] as const, "For sale or to let")) }),
    run: async ({ status, market }, ctx) => {
      const where = { agencyId: ctx.agencyId, ...(status ? { status: String(status) } : {}), ...(market ? { market: String(market) } : {}) };
      const [total, rows] = await Promise.all([
        prisma.property.count({ where }),
        prisma.property.findMany({ where, include: { viewings: { where: { startAt: { gte: new Date() }, status: { in: ["OPEN", "BOOKED"] } }, select: { status: true } } }, orderBy: { updatedAt: "desc" }, take: 60 }),
      ]);
      return { total, showing: rows.length, properties: rows.map((p) => ({ propertyId: p.id, address: p.address, status: p.status, price: money(p.price, p.market), bedrooms: p.bedrooms, openSlots: p.viewings.filter((v) => v.status === "OPEN").length, booked: p.viewings.filter((v) => v.status === "BOOKED").length, missing: listingGaps(p).map((g) => g.label) })) };
    },
  },
};

export const propertyChanges: Record<string, Change> = {
  set_property_status: {
    description: "Change a property's status (e.g. under offer, let agreed, withdrawn).",
    input: shape({ propertyId: id("Property id"), status: oneOf(statusWords, "New status") }),
    describe: async ({ propertyId, status }, ctx) => {
      const address = await addressOf(ctx.agencyId, propertyId);
      return address && `mark ${address} as ${String(status).toLowerCase().replace("_", " ")}`;
    },
    run: async ({ propertyId, status }, ctx) => {
      const no = await noRoomBack(ctx.agencyId, String(propertyId), String(status));
      if (no) return refused(no);
      return (await setPropertyStatus(ctx.agencyId, String(propertyId), String(status))) ? done("Done.", String(propertyId), `/properties/${propertyId}`) : refused("That property wasn't found.");
    },
  },
  add_property: {
    description: "Add a property to the books, for sale or to let.",
    input: shape({ market: oneOf(["SALE", "LET"] as const, "For sale or to let"), address: str("The address, without the postcode", 200), postcode: str("UK postcode", 10), kind: oneOf(kinds, "What it is"), bedrooms: int("Bedrooms", 0, 20), price: int("Asking price, or monthly rent, in pounds", 1, 100_000_000), ...words }),
    logged: true,
    describe: async (i) => `add ${i.address}, ${i.postcode} ${i.market === "SALE" ? "for sale" : "to let"} at ${money(Number(i.price), String(i.market))} (${details(i, ["market", "address", "postcode", "price"])})`,
    run: async (i, ctx) => from(await saveProperty(ctx.user, asValues(i)), `Added ${i.address}.`, (x) => `/properties/${x}`),
  },
  update_property: {
    description: "Change a property's details, price, description or features. Give only what changes; features replaces the whole list.",
    input: shape({ propertyId: id("Property id"), address: optional(str("The address", 200)), postcode: optional(str("UK postcode", 10)), kind: optional(oneOf(kinds, "What it is")), bedrooms: optional(int("Bedrooms", 0, 20)), price: optional(int("Asking price, or monthly rent, in pounds", 1, 100_000_000)), ...words }),
    logged: true,
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      return address && `change ${address} (${details(i)})`;
    },
    run: async ({ propertyId, ...i }, ctx) => {
      const p = await prisma.property.findFirst({ where: { id: String(propertyId), agencyId: ctx.agencyId } });
      if (!p) return refused("That property isn't there any more.");
      const now = { recordId: p.id, market: p.market, address: p.address, postcode: p.postcode, kind: p.kind, bedrooms: String(p.bedrooms), price: String(p.price), summary: p.summary, features: p.features.join("\n") };
      return from(await saveProperty(ctx.user, over(now, i)), "Changed.", (x) => `/properties/${x}`);
    },
  },
};
