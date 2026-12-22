import type { Tool } from "@/lib/ai";
import { AGENCY_KINDS, KINDS, PROPERTY_KINDS, REGIONS } from "@/lib/compliance";
import { saveRecord, setRegion } from "@/lib/compliance-save";
import { complianceItems, day, hrefFor } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { closeNotice, endTenancy, recordPaperwork, saveNotice, saveTenancy } from "@/lib/legals/save";
import { GROUNDS, NOTICE_KINDS, noticeStatus, tenancyItems } from "@/lib/legals/rules";
import { legalItems, noticeFacts, tenancyFacts } from "@/lib/legals/store";
import { poundsLabel } from "@/lib/pounds";
import { bool, date, id, int, oneOf, optional, shape, str } from "@/lib/schema";
import { londonDay } from "@/lib/time";

import { asValues, details, dayWords, done, from, over, refused, type Change, type OfficeCtx } from "../action";
import { addressOf } from "./common";

// Compliance and Legals. Both keep dates and paperwork; neither gives advice.

const kinds = Object.keys(KINDS) as [string, ...string[]];
const regions = REGIONS.map((r) => r.slug) as [string, ...string[]];
const PAPERWORK = { rightToRent: "right to rent check", terms: "written terms", protect: "deposit protection", depositInfo: "deposit details" } as const;
const href = (x: string) => `/legals/${x}`;
const line = async (agencyId: string, tenancyId: unknown) => {
  const t = await prisma.tenancy.findFirst({ where: { id: String(tenancyId), agencyId }, include: { property: { select: { address: true } } } });
  return t && `${t.tenants}'s tenancy at ${t.property.address}`;
};
const notice = (agencyId: string, noticeId: unknown) => prisma.legalNotice.findFirst({ where: { id: String(noticeId), agencyId }, include: { tenancy: { select: { id: true, tenants: true } } } });

const tenancyFields = {
  phone: optional(str("A tenant's phone number", 30)),
  email: optional(str("A tenant's email", 120)),
  rentDay: optional(int("Day of the month rent is due", 1, 31)),
  rightToRentOn: optional(date("Day right to rent was checked")),
  rightToRentUntil: optional(date("Day someone's right to rent runs out, if it does")),
  termsOn: optional(date("Day written terms were given")),
  deposit: optional(str("Deposit in pounds, e.g. 1384.61, or 0 for none", 12)),
  depositOn: optional(date("Day the deposit was received")),
  protectedOn: optional(date("Day the deposit was protected")),
  depositScheme: optional(str("The deposit scheme", 120)),
  depositInfoOn: optional(date("Day the tenant was told how it's protected")),
  notes: optional(str("Notes", 2000)),
};

export const legalReads: Record<string, Tool<OfficeCtx>> = {
  due: {
    description: "What's overdue, due soon or missing across Compliance (certificates, licences, memberships) and Legals (tenancy paperwork and notices), most urgent first.",
    input: shape({ area: optional(oneOf(["compliance", "legals"] as const, "Only one of them")) }),
    run: async ({ area }, ctx) => {
      const [c, l] = await Promise.all([area === "legals" ? [] : complianceItems(ctx.agencyId), area === "compliance" ? [] : legalItems(ctx.agencyId)]);
      const need = <T extends { status: { state: string } }>(items: T[]) => items.filter((i) => ["overdue", "soon", "missing"].includes(i.status.state));
      const cs = need(c);
      const ls = need(l);
      return {
        compliance: { total: cs.length, items: cs.slice(0, 40).map((i) => ({ what: KINDS[i.kind].label, kind: i.kind, propertyId: i.property?.id, where: i.property?.address ?? "The agency", state: i.status.state, status: i.status.label })) },
        legals: { total: ls.length, items: ls.slice(0, 40).map((i) => ({ what: i.label, tenancyId: i.tenancyId, tenants: i.tenants, where: i.address, state: i.status.state, status: i.status.label })) },
      };
    },
  },
  tenancies: {
    description: "The agency's tenancies: current and coming ones, or all of them.",
    input: shape({ all: optional(bool("Include ended ones")) }),
    run: async ({ all }, ctx) => {
      const today = new Date(`${londonDay()}T00:00:00Z`);
      const where = { agencyId: ctx.agencyId, ...(all ? {} : { OR: [{ endOn: null }, { endOn: { gte: today } }] }) };
      const [total, rows] = await Promise.all([prisma.tenancy.count({ where }), prisma.tenancy.findMany({ where, include: { property: { select: { address: true } } }, orderBy: { startOn: "desc" }, take: 60 })]);
      return { total, tenancies: rows.map((t) => ({ tenancyId: t.id, tenants: t.tenants, address: t.property.address, rent: `£${t.rent} pcm`, starts: day(t.startOn), ends: day(t.endOn) })) };
    },
  },
  tenancy: {
    description: "One tenancy in full: rent, deposit, paperwork and what's due, and any notices.",
    input: shape({ tenancyId: id("Tenancy id") }),
    run: async ({ tenancyId }, ctx) => {
      const t = await prisma.tenancy.findFirst({ where: { id: String(tenancyId), agencyId: ctx.agencyId }, include: { property: { select: { id: true, address: true } }, notices: { orderBy: { createdAt: "desc" } } } });
      if (!t) return { error: "Not found" };
      const f = tenancyFacts(t);
      return { tenants: t.tenants, phone: t.phone, email: t.email, propertyId: t.property.id, address: t.property.address, ...f, depositPence: undefined, deposit: t.depositPence === null ? null : poundsLabel(t.depositPence), depositScheme: t.depositScheme, notes: t.notes, paperwork: tenancyItems(f, londonDay()).map((i) => ({ item: i.key, what: i.label, state: i.status.state, status: i.status.label })), notices: t.notices.map((n) => ({ noticeId: n.id, kind: n.kind, grounds: n.grounds, newRent: n.newRent, given: day(n.servedOn), takesEffect: day(n.effectiveOn), status: noticeStatus(noticeFacts(n), londonDay()).label })) };
    },
  },
};

export const legalChanges: Record<string, Change> = {
  record_certificate: {
    description: `Record a certificate, licence, test or membership in Compliance, or that there's nothing to track. ${AGENCY_KINDS.join(" and ")} are the agency's own, without a property; ${PROPERTY_KINDS.join(", ")} need a property to let. Leave expiresOn out to use the usual length; licence, cmp and redress need it.`,
    input: shape({ kind: oneOf(kinds, "Which"), propertyId: optional(id("Property id")), issuedOn: optional(date("Day it was issued, checked or tested")), expiresOn: optional(date("Day it runs out")), rating: optional(oneOf(["A", "B", "C", "D", "E", "F", "G"] as const, "EPC band")), reference: optional(str("Certificate or licence number", 120)), link: optional(str("Link to the document, https://", 1000)), notNeeded: optional(bool("Nothing to track; notes must say why")), notes: optional(str("Notes", 1000)) }),
    logged: true,
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      if (i.propertyId && !address) return null;
      return `record ${KINDS[i.kind as keyof typeof KINDS].label.toLowerCase()} for ${address ?? "the agency"} (${details(i, ["kind"])})`;
    },
    run: async (i, ctx) => {
      const r = await saveRecord(ctx.user, asValues(i));
      return r.ok ? done("Recorded.", r.id, hrefFor(r.kind, r.propertyId)) : refused(r.error);
    },
  },
  set_property_region: {
    description: "Set which region of England a property is in, which sets its rental register deadline.",
    input: shape({ propertyId: id("Property id"), region: oneOf(regions, "The region") }),
    logged: true,
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      return address && `set ${address}'s region to ${REGIONS.find((r) => r.slug === i.region)?.label}`;
    },
    run: async (i, ctx) => ((await setRegion(ctx.user, String(i.region), String(i.propertyId))) ? done("Set.", undefined, hrefFor("register", String(i.propertyId))) : refused("That property isn't there any more.")),
  },
  add_tenancy: {
    description: "Add a tenancy at a property to let. It marks the property let, or let agreed if it hasn't started. Only include dates for things that have been done.",
    input: shape({ propertyId: id("Property id"), tenants: str("Everyone named on the agreement", 300), rent: int("Monthly rent in pounds", 1, 100_000), startOn: date("The day it starts"), ...tenancyFields, dealId: optional(id("The agreed offer it came from")) }),
    logged: true,
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      return address && `add a tenancy at ${address} for ${i.tenants} (${details(i, ["tenants"])})`;
    },
    run: async (i, ctx) => from(await saveTenancy(ctx.user, asValues(i)), "Added to Legals.", href),
  },
  update_tenancy: {
    description: "Correct a tenancy's details. Give only what changes. Rent increases go through record_notice, not here.",
    input: shape({ tenancyId: id("Tenancy id"), tenants: optional(str("Everyone named on the agreement", 300)), startOn: optional(date("The day it starts")), ...tenancyFields }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `change ${what} (${details(i)})`;
    },
    run: async ({ tenancyId, ...i }, ctx) => {
      const t = await prisma.tenancy.findFirst({ where: { id: String(tenancyId), agencyId: ctx.agencyId } });
      if (!t) return refused("That tenancy isn't there any more.");
      const d = (x: Date | null) => day(x) ?? "";
      const now = { recordId: t.id, tenants: t.tenants, phone: t.phone ?? "", email: t.email ?? "", rent: String(t.rent), rentDay: String(t.rentDay), startOn: d(t.startOn), rentChangedOn: d(t.rentChangedOn), rightToRentOn: d(t.rightToRentOn), rightToRentUntil: d(t.rightToRentUntil), termsOn: d(t.termsOn), deposit: t.depositPence === null ? "" : String(t.depositPence / 100), depositOn: d(t.depositOn), protectedOn: d(t.protectedOn), depositScheme: t.depositScheme, depositInfoOn: d(t.depositInfoOn), link: t.link ?? "", notes: t.notes };
      return from(await saveTenancy(ctx.user, over(now, i)), "Changed.", href);
    },
  },
  record_tenancy_paperwork: {
    description: "Record the day a piece of a tenancy's paperwork was done. Only when the office says it has been done.",
    input: shape({ tenancyId: id("Tenancy id"), item: oneOf(Object.keys(PAPERWORK) as [string, ...string[]], "Which"), on: date("The day it was done") }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `record the ${PAPERWORK[i.item as keyof typeof PAPERWORK]} done on ${dayWords(i.on)} for ${what}`;
    },
    run: async (i, ctx) => from(await recordPaperwork(ctx.user, String(i.tenancyId), String(i.item), String(i.on)), "Recorded.", href),
  },
  record_notice: {
    description: `Record a notice that has already been given on its official form: a rent increase (RENT), notice to leave (POSSESSION) or the tenant's own (TENANT). This doesn't write or serve one, and you mustn't choose grounds for the office. Grounds: ${GROUNDS.map((g) => `${g.code} ${g.label}`).join("; ")}.`,
    input: shape({ tenancyId: id("Tenancy id"), kind: oneOf(Object.keys(NOTICE_KINDS) as [string, ...string[]], "Which notice"), servedOn: date("The day it was given"), effectiveOn: date("The day it takes effect"), newRent: optional(int("RENT: the new monthly rent in pounds", 1, 100_000)), grounds: optional(str("POSSESSION: the ground codes on the form, comma separated", 60)), notes: optional(str("Notes", 2000)) }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `record ${NOTICE_KINDS[i.kind as keyof typeof NOTICE_KINDS].label.toLowerCase()} on ${what} (${details(i, ["kind"])})`;
    },
    run: async (i, ctx) => from(await saveNotice(ctx.user, { ...asValues(i), grounds: String(i.grounds ?? "").replace(/\s+/g, "") }), "Recorded in Legals.", () => href(String(i.tenancyId))),
  },
  close_notice: {
    description: "Confirm a notice has taken effect (the new rent starts, or the tenancy ends), or withdraw it.",
    input: shape({ noticeId: id("Notice id from tenancy"), confirm: bool("True to confirm it took effect, false to withdraw it") }),
    logged: true,
    describe: async (i, ctx) => {
      const n = await notice(ctx.agencyId, i.noticeId);
      return n && `${i.confirm ? "confirm" : "withdraw"} the ${NOTICE_KINDS[n.kind as keyof typeof NOTICE_KINDS]?.label.toLowerCase() ?? "notice"} for ${n.tenancy.tenants}`;
    },
    run: async (i, ctx) => {
      const n = await notice(ctx.agencyId, i.noticeId);
      return from(await closeNotice(ctx.user, String(i.noticeId), !!i.confirm), i.confirm ? "Confirmed." : "Withdrawn.", () => href(n?.tenancy.id ?? ""));
    },
  },
  end_tenancy: {
    description: "Record that a tenancy has ended. The property's status is changed separately.",
    input: shape({ tenancyId: id("Tenancy id"), endOn: date("The last day, today or earlier") }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `end ${what} on ${dayWords(i.endOn)}`;
    },
    run: async (i, ctx) => from(await endTenancy(ctx.user, String(i.tenancyId), String(i.endOn)), "Ended.", href),
  },
};
