import type { Agreement } from "@prisma/client";

import type { Tool } from "@/lib/ai";
import { AGENCY_KINDS, KINDS, PROPERTY_KINDS, REGIONS } from "@/lib/compliance";
import { saveRecord, setRegion } from "@/lib/compliance-save";
import { complianceItems, day, hrefFor } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { idFromHref } from "@/lib/files/types";
import { agreementItems, agreementLabel, landlordItems, matterStatus, ownershipItems, percent, type OwnerItem } from "@/lib/legals/owners";
import { agreementFacts, collectsFor, landlordFacts, liveOn, matterFacts, ownerItems, ownershipFacts, rentFrom } from "@/lib/legals/owners-store";
import { closeNotice, endTenancy, recordPaperwork, saveNotice, saveTenancy } from "@/lib/legals/save";
import { GROUNDS, NOTICE_KINDS, noticeStatus, tenancyItems } from "@/lib/legals/rules";
import { legalItems, noticeFacts, tenancyFacts } from "@/lib/legals/store";
import { poundsLabel } from "@/lib/pounds";
import { bool, date, id, int, oneOf, optional, shape, str } from "@/lib/schema";
import { londonDay } from "@/lib/time";
import { recordsOf } from "@/lib/walkthroughs/record";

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
/** A document's link, and its fileId when it's kept in Docs. */
const document = (link: string | null) => ({ link, fileId: idFromHref(link) });
const checks = (items: OwnerItem[]) => items.map((i) => ({ what: i.label, state: i.status.state, status: i.status.label }));
const agreementOf = (a: Agreement & { landlord: { name: string; kind: string } }, today: string) => {
  const f = agreementFacts(a);
  return { agreementId: a.id, title: `${agreementLabel(a.kind)} agreement`, kind: a.kind, with: a.landlord.name, landlordId: a.landlordId, status: f.endedOn && f.endedOn < today ? "ended" : f.startOn > today ? "coming" : "current", signedOn: f.signedOn, startOn: f.startOn, fixedUntil: f.fixedUntil, endedOn: f.endedOn, noticeDays: a.noticeDays, feeIncludingVat: { percent: a.feeBp === null ? null : percent(a.feeBp), fixed: a.feePence === null ? null : poundsLabel(a.feePence) }, repairLimit: a.repairLimitPence === null ? null : poundsLabel(a.repairLimitPence), ...document(a.link), notes: a.notes, checks: checks(agreementItems(f, today)) };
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
    description: "What's overdue, due soon or missing across Compliance (certificates, licences, memberships) and Legals (tenancy paperwork, notices, landlords, ownerships, agreements and other legal records), most urgent first.",
    input: shape({ area: optional(oneOf(["compliance", "legals"] as const, "Only one of them")) }),
    run: async ({ area }, ctx) => {
      const [c, l, o] = await Promise.all([area === "legals" ? [] : complianceItems(ctx.agencyId), area === "compliance" ? [] : legalItems(ctx.agencyId), area === "compliance" ? [] : ownerItems(ctx.agencyId)]);
      const need = <T extends { status: { state: string } }>(items: T[]) => items.filter((i) => ["overdue", "soon", "missing"].includes(i.status.state));
      const cs = need(c);
      const ls = need(l);
      const os = need(o);
      return {
        compliance: { total: cs.length, items: cs.slice(0, 40).map((i) => ({ what: KINDS[i.kind].label, kind: i.kind, propertyId: i.property?.id, where: i.property?.address ?? "The agency", state: i.status.state, status: i.status.label })) },
        legals: { total: ls.length, items: ls.slice(0, 40).map((i) => ({ what: i.label, tenancyId: i.tenancyId, tenants: i.tenants, where: i.address, state: i.status.state, status: i.status.label })) },
        owners: { total: os.length, items: os.slice(0, 40).map((i) => ({ what: i.label, about: i.about, detail: i.detail, page: i.href, state: i.status.state, status: i.status.label })) },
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
    description: "One tenancy in full: rent, deposit and its protection, paperwork and what's due, notices, who owns the property, and its agreements: the tenancy agreement, and the agency's own with the landlord. moveInRecords are the photographed records of the home as they moved in, and the day each tenant signed, or null. A fileId is the copy in Docs. Tenurage doesn't record when a tenancy agreement was signed, so never say when.",
    input: shape({ tenancyId: id("Tenancy id") }),
    run: async ({ tenancyId }, ctx) => {
      const t = await prisma.tenancy.findFirst({ where: { id: String(tenancyId), agencyId: ctx.agencyId }, include: { property: { select: { id: true, address: true, ownership: { include: { owners: { include: { landlord: { select: { name: true } } } } } }, agreements: { include: { landlord: { select: { name: true, kind: true } } }, orderBy: { startOn: "desc" } } } }, notices: { orderBy: { createdAt: "desc" } } } });
      if (!t) return { error: "Not found" };
      const f = tenancyFacts(t);
      const today = londonDay();
      const moveInRecords = (await recordsOf(t)).filter((w) => w.kind === "move_in").map((w) => ({ walkthroughId: w.id, status: w.status === "LOCKED" ? "locked" : "not locked", page: `/walkthroughs/${w.id}`, tenants: w.signOffs.map((s) => ({ name: s.name, signedOn: s.signedAt && londonDay(s.signedAt) })) }));
      // The landlord's agreements that ran during this tenancy, not ones from before or after it.
      const during = t.property.agreements.filter((a) => (!t.endOn || a.startOn <= t.endOn) && (!a.endedOn || a.endedOn >= t.startOn));
      const agreements = [{ title: "Tenancy agreement", kind: "TENANCY", with: t.tenants, status: f.endOn && f.endOn < today ? "ended" : f.startOn > today ? "coming" : "current", startOn: f.startOn, endedOn: f.endOn, ...document(t.link) }, ...during.map((a) => agreementOf(a, today))];
      return { agreements, moveInRecords, landlords: t.property.ownership?.owners.map((o) => ({ landlordId: o.landlordId, name: o.landlord.name, share: percent(o.shareBp) })) ?? [], tenants: t.tenants, phone: t.phone, email: t.email, propertyId: t.property.id, address: t.property.address, ...f, depositPence: undefined, deposit: t.depositPence === null ? null : poundsLabel(t.depositPence), depositScheme: t.depositScheme, notes: t.notes, paperwork: tenancyItems(f, londonDay()).map((i) => ({ item: i.key, what: i.label, state: i.status.state, status: i.status.label })), notices: t.notices.map((n) => ({ noticeId: n.id, kind: n.kind, grounds: n.grounds, newRent: n.newRent, given: day(n.servedOn), takesEffect: day(n.effectiveOn), status: noticeStatus(noticeFacts(n), londonDay()).label })) };
    },
  },
  landlords: {
    description: "Landlords and sellers the agency acts for, by name, contact or phone; or all of them.",
    input: shape({ search: optional(str("Part of a name, contact, email or phone number", 80)) }),
    run: async ({ search }, ctx) => {
      const has = { contains: String(search ?? ""), mode: "insensitive" as const };
      const digits = String(search ?? "").replace(/\D/g, "").replace(/^0/, "");
      const where = { agencyId: ctx.agencyId, archivedAt: null, ...(search ? { OR: [{ name: has }, { contact: has }, { email: has }, ...(digits.length > 4 ? [{ phone: { contains: digits } }] : [])] } : {}) };
      const [total, rows] = await Promise.all([prisma.landlord.count({ where }), prisma.landlord.findMany({ where, include: { shares: { select: { ownership: { select: { property: { select: { address: true } } } } } } }, orderBy: { name: "asc" }, take: 60 })]);
      return { total, landlords: rows.map((l) => ({ landlordId: l.id, name: l.name, contact: l.contact, phone: l.phone, email: l.email, owns: l.shares.map((s) => s.ownership.property.address) })) };
    },
  },
  landlord: {
    description: "One landlord or seller in full: how to reach them, checks, what they own, their agreements and other legal records.",
    input: shape({ landlordId: id("Landlord id") }),
    run: async ({ landlordId }, ctx) => {
      const where = { id: String(landlordId), agencyId: ctx.agencyId };
      const today = londonDay();
      const [l, rent] = await Promise.all([
        prisma.landlord.findFirst({ where, include: { shares: { include: { ownership: { include: { property: { select: { id: true, address: true } } } } } }, agreements: { include: { landlord: { select: { name: true, kind: true } }, property: { select: { address: true } } }, orderBy: { startOn: "desc" } }, matters: true } }),
        prisma.landlord.findFirst({ where, include: rentFrom(today) }),
      ]);
      if (!l || !rent) return { error: "Not found" };
      return {
        name: l.name, kind: l.kind, companyNumber: l.companyNumber, contact: l.contact, phone: l.phone, email: l.email, address: l.address, livesAbroad: l.abroad, archived: !!l.archivedAt, notes: l.notes,
        checks: checks(landlordItems(landlordFacts(l), collectsFor(rent))),
        owns: l.shares.map((s) => ({ propertyId: s.ownership.property.id, address: s.ownership.property.address, share: percent(s.shareBp) })),
        agreements: l.agreements.map((a) => ({ address: a.property.address, ...agreementOf(a, today) })),
        otherRecords: l.matters.map((m) => ({ title: m.title, next: m.nextWhat, status: matterStatus(matterFacts(m), today).label })),
      };
    },
  },
  ownership: {
    description: "Who owns one property and how: owners and shares, tenure, title, lease, consents to let, and the agency's agreement on it now.",
    input: shape({ propertyId: id("Property id") }),
    run: async ({ propertyId }, ctx) => {
      const today = londonDay();
      const p = await prisma.property.findFirst({ where: { id: String(propertyId), agencyId: ctx.agencyId }, include: { ownership: { include: { owners: { include: { landlord: true } } } }, agreements: { where: liveOn(today), include: { landlord: { select: { name: true, kind: true } } } } } });
      if (!p) return { error: "Not found" };
      const o = p.ownership;
      return {
        address: p.address,
        ownership: o ? { owners: o.owners.map((x) => ({ landlordId: x.landlordId, name: x.landlord.name, phone: x.landlord.phone, email: x.landlord.email, share: percent(x.shareBp) })), held: o.held, tenure: o.tenure, titleNumber: o.titleNumber, leaseEndsOn: day(o.leaseEndsOn), freeholder: o.freeholder, ...document(o.link), notes: o.notes, checks: checks(ownershipItems(ownershipFacts(o, p.market))) } : null,
        agreements: p.agreements.map((a) => agreementOf(a, today)),
      };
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
