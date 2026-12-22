import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { onScreen } from "@/lib/swarmp/page";
import { CHANGES, changesFor, READS, runChange, swarmpCtx, type OfficeCtx } from "@/lib/office";
import { addDays, londonDay, londonTime } from "@/lib/time";

// Swarmp's look-ups and changes against a real database: each does what its
// form does, says who did it, refuses what the form refuses, and never reaches
// another agency's records.

let ctx: OfficeCtx;
let negotiator: OfficeCtx;
let other: OfficeCtx;
let propertyId = "";
let applicantId = "";

const run = (name: string, input: Record<string, unknown>, by = ctx) => runChange(name, input, by);
const read = (name: string, input: Record<string, unknown> = {}, by = ctx) => READS[name]!.run(input, by) as Promise<never>;
const say = (name: string, input: Record<string, unknown>, by = ctx) => CHANGES[name]!.describe(input, by);
const lastAudit = () => prisma.auditEvent.findFirstOrThrow({ where: { agencyId: ctx.agencyId }, orderBy: { createdAt: "desc" } });
const soon = addDays(londonDay(), 3);

async function office(name: string, role: "ADMIN" | "NEGOTIATOR", agencyId?: string): Promise<OfficeCtx> {
  const id = agencyId ?? (await prisma.agency.create({ data: { name, slug: `${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}`, plan: "mega" } })).id;
  const u = await prisma.user.create({ data: { agencyId: id, email: `${role.toLowerCase()}-${name.replace(/\W+/g, "")}-${Date.now()}@contract.test`.toLowerCase(), passwordHash: "x", firstName: "Sam", lastName: name, role } });
  return { agencyId: id, user: { id: u.id, email: u.email, agencyId: id, firstName: u.firstName, lastName: u.lastName, role } };
}

before(async () => {
  ctx = await office("Copilot Lettings", "ADMIN");
  negotiator = await office("Negotiator", "NEGOTIATOR", ctx.agencyId);
  other = await office("Elsewhere Lettings", "ADMIN");
  const p = await run("add_property", { market: "LET", address: "14 Cotham Grove, Bristol", postcode: "bs6 6al", kind: "flat", bedrooms: 2, price: 1450 });
  assert.ok(p.ok, p.message);
  propertyId = p.id!;
  const a = await run("add_applicant", { firstName: "Priya", lastName: "Shah", market: "LET", maxPrice: 1500, minBedrooms: 2, phone: "07700 900123", propertyId });
  assert.ok(a.ok, a.message);
  applicantId = a.id!;
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [ctx.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
});

test("every change has a clear description, and no name is both a look-up and a change", () => {
  for (const [name, c] of Object.entries(CHANGES)) {
    assert.ok(c.description.length > 15, name);
    assert.ok(!(name in READS), name);
  }
});

test("a change made through Swarmp is in the audit trail under the person who approved it, once", async () => {
  const before = await prisma.auditEvent.count({ where: { agencyId: ctx.agencyId } });
  assert.ok((await run("update_property", { propertyId, price: 1475 })).ok);
  assert.equal(await prisma.auditEvent.count({ where: { agencyId: ctx.agencyId } }), before + 1);
  const audit = await lastAudit();
  assert.equal(audit.actorEmail, ctx.user.email);
  assert.match(audit.summary, /through Swarmp/);
  const p = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
  assert.equal(p.price, 1475);
  assert.equal(p.address, "14 Cotham Grove, Bristol");
});

test("viewings are opened, booked, moved and cancelled, and a taken slot says so", async () => {
  assert.ok((await run("add_slots", { propertyId, day: soon, time: "10:00", count: 2, minutes: 30 })).ok);
  const { slots } = (await read("property", { propertyId })) as { slots: { viewingId: string; status: string }[] };
  assert.equal(slots.length, 2);
  const first = slots[0]!;
  const second = slots[1]!;
  assert.match((await say("book_viewing", { viewingId: first.viewingId, applicantId }))!, /^book Priya Shah to view 14 Cotham Grove/);
  const booked = await run("book_viewing", { viewingId: first.viewingId, applicantId }, swarmpCtx(ctx.agencyId));
  assert.ok(booked.ok, booked.message);
  assert.equal(booked.id, first.viewingId);
  const audit = await lastAudit();
  assert.equal(audit.actorEmail, "Swarmp");
  assert.equal(audit.actorId, null);
  const taken = await run("book_viewing", { viewingId: first.viewingId, applicantId });
  assert.equal(taken.ok, false);
  assert.ok(taken.message.length > 5);
  const moved = await run("move_viewing", { viewingId: first.viewingId, toViewingId: second.viewingId });
  assert.ok(moved.ok, moved.message);
  const list = (await read("viewings", { day: soon })) as { viewingId: string; status: string; who: string | null }[];
  const now = list.find((v) => v.who === "Priya Shah")!;
  assert.ok((await run("cancel_viewing", { viewingId: now.viewingId })).ok);
  assert.equal(((await read("viewings", { day: soon })) as { who: string | null }[]).filter((v) => v.who).length, 0);
});

test("a repair is logged with a contractor and a visit, arranged a bit at a time, noted, closed and reopened", async () => {
  const partner = await run("add_partner", { name: "Bristol Boilers", kind: "contractor", phone: "0117 496 0000" });
  assert.ok(partner.ok, partner.message);
  const r = await run("log_repair", { propertyId, title: "No hot water", urgency: "EMERGENCY", reporterName: "Tom", partnerId: partner.id });
  assert.ok(r.ok, r.message);
  assert.ok((await run("arrange_repair", { repairId: r.id, date: soon, time: "09:30" })).ok);
  const saved = await prisma.repair.findUniqueOrThrow({ where: { id: r.id } });
  assert.equal(saved.partnerId, partner.id);
  assert.equal(saved.visitAt?.getTime(), londonTime(soon, "09:30")!.getTime());
  assert.ok((await run("add_repair_note", { repairId: r.id, note: "Tenant is in all morning" })).ok);
  const seen = (await read("repair", { repairId: r.id })) as { history: string[]; contractor: { name: string } };
  assert.ok(seen.history.some((h) => h.includes("Tenant is in all morning")));
  const inCalendar = (await read("calendar", { from: soon, days: 1 })) as { items: { title: string }[] };
  assert.ok(inCalendar.items.length > 0);
  assert.ok((await run("close_repair", { repairId: r.id, outcome: "DONE", cost: "85.50" })).ok);
  assert.equal((await run("close_repair", { repairId: r.id, outcome: "DONE" })).ok, false);
  assert.ok((await run("reopen_repair", { repairId: r.id })).ok);
});

test("an appointment is added, moved without losing the rest, and deleted", async () => {
  const e = await run("add_event", { title: "Valuation", day: soon, from: "14:00", to: "15:00", propertyId, notes: "Ring first" });
  assert.ok(e.ok, e.message);
  assert.match(e.href!, new RegExp(soon));
  assert.ok((await run("update_event", { eventId: e.id, from: "16:00", to: "17:00" })).ok);
  const saved = await prisma.calendarEvent.findUniqueOrThrow({ where: { id: e.id } });
  assert.equal(saved.startAt.getTime(), londonTime(soon, "16:00")!.getTime());
  assert.equal(saved.notes, "Ring first");
  assert.equal(saved.propertyId, propertyId);
  assert.ok((await run("delete_event", { eventId: e.id })).ok);
});

test("an offer is recorded, accepted and stepped through, and a tenancy is added from it", async () => {
  const o = await run("record_offer", { propertyId, applicantId, amount: 1450, conditions: "One cat" });
  assert.ok(o.ok, o.message);
  assert.ok((await run("record_owner_told", { offerId: o.id, on: londonDay() })).ok);
  assert.ok((await run("move_offer", { offerId: o.id, to: "ACCEPT" })).ok);
  const seen = (await read("offer", { offerId: o.id })) as { steps: { step: string }[] };
  const step = seen.steps[0]!.step;
  assert.ok((await run("tick_offer_step", { offerId: o.id, step, done: true })).ok);
  const t = await run("add_tenancy", { propertyId, tenants: "Priya Shah", rent: 1450, startOn: soon, dealId: o.id });
  assert.ok(t.ok, t.message);
  assert.ok((await run("update_tenancy", { tenancyId: t.id, notes: "Has a cat" })).ok);
  assert.ok((await run("record_tenancy_paperwork", { tenancyId: t.id, item: "terms", on: londonDay() })).ok);
  const tenancy = (await read("tenancy", { tenancyId: t.id })) as { rent: number; notes: string; paperwork: unknown[] };
  assert.equal(tenancy.rent, 1450);
  assert.equal(tenancy.notes, "Has a cat");
  assert.ok(tenancy.paperwork.length > 0);
  assert.ok(((await read("tenancies")) as { total: number }).total >= 1);
});

test("a certificate is recorded and what's due changes", async () => {
  const gas = async () => ((await read("due", { area: "compliance" })) as { compliance: { items: { kind: string; propertyId?: string }[] } }).compliance.items.some((i) => i.kind === "gas" && i.propertyId === propertyId);
  assert.equal(await gas(), true);
  const r = await run("record_certificate", { kind: "gas", propertyId, issuedOn: londonDay() });
  assert.ok(r.ok, r.message);
  assert.equal(await gas(), false);
});

test("an enquiry is added, given to someone and closed", async () => {
  const e = await run("add_enquiry", { source: "phone", name: "Tom", message: "Is the flat still going?" });
  assert.ok(e.ok, e.message);
  assert.ok((await run("assign_enquiry", { enquiryId: e.id, userId: negotiator.user.id })).ok);
  assert.ok((await run("close_enquiry", { enquiryId: e.id })).ok);
  assert.equal((await run("close_enquiry", { enquiryId: e.id })).ok, false);
});

test("only an admin can change the team, whatever Swarmp is told", async () => {
  assert.ok(!("add_team_member" in changesFor(negotiator.user)));
  const input = { firstName: "New", lastName: "Person", email: `new-${Date.now()}@contract.test`, role: "ADMIN" };
  assert.equal((await run("add_team_member", input, negotiator)).ok, false);
  assert.equal((await run("add_team_member", input, swarmpCtx(ctx.agencyId))).ok, false);
  assert.equal((await run("set_team_access", { userId: ctx.user.id, access: "NEGOTIATOR" })).ok, false);
  const added = await run("add_team_member", input);
  assert.ok(added.ok, added.message);
  assert.ok(!added.message.includes("http"), "a password link must not go through the chat");
});

test("another agency's records can't be read, proposed or changed", async () => {
  assert.deepEqual(await read("property", { propertyId }, other), { error: "Not found" });
  assert.deepEqual(await read("applicant", { applicantId }, other), { error: "Not found" });
  for (const [name, input] of Object.entries({
    update_property: { propertyId, price: 1 },
    set_property_status: { propertyId, status: "SOLD" },
    update_applicant: { applicantId, notes: "x" },
    set_applicant_status: { applicantId, status: "ARCHIVED" },
    set_applicant_on_listing: { propertyId, applicantId, on: true },
    log_repair: { propertyId, title: "x", urgency: "ROUTINE" },
    record_offer: { propertyId, applicantId, amount: 1 },
    add_tenancy: { propertyId, tenants: "x", rent: 1, startOn: soon },
    record_certificate: { kind: "gas", propertyId, issuedOn: londonDay() },
    add_event: { title: "x", day: soon, from: "10:00", to: "11:00", propertyId },
    set_team_access: { userId: ctx.user.id, access: "deactivate" },
  })) {
    assert.equal(await say(name, input, other), null, `${name} was proposed`);
    assert.equal((await run(name, input, other)).ok, false, `${name} ran`);
  }
  const p = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
  assert.notEqual(p.price, 1);
});

test("an unknown change, a bad input and a made-up field are refused in words", async () => {
  for (const [name, input] of [["constructor", {}], ["add_slots", { propertyId }], ["close_enquiry", { enquiryId: "x", agencyId: other.agencyId }]] as const) {
    const r = await run(name, input);
    assert.equal(r.ok, false);
    assert.ok(r.message);
  }
});

test("Swarmp reads who owns a property, what's agreed, and the signed copy in Docs", async () => {
  const { agencyId } = ctx;
  const file = "abcdef0123456789";
  const l = await prisma.landlord.create({ data: { agencyId, name: "Mina Hale", phone: "+447700900399" } });
  const p = await prisma.property.create({ data: { agencyId, market: "LET", address: "5 Owner Street, Bristol", postcode: "BS6 6AL", price: 1300 } });
  await prisma.ownership.create({ data: { agencyId, propertyId: p.id, owners: { create: { landlordId: l.id, shareBp: 10_000 } } } });
  const on = (n: number) => new Date(`${addDays(londonDay(), n)}T00:00:00Z`);
  const terms = { agencyId, propertyId: p.id, landlordId: l.id, kind: "MANAGED" };
  const now = await prisma.agreement.create({ data: { ...terms, startOn: on(-300), signedOn: on(-301), feeBp: 1440, link: `/docs/files/${file}` } });
  await prisma.agreement.create({ data: { ...terms, startOn: on(-900), endedOn: on(-400) } });
  const t = await prisma.tenancy.create({ data: { agencyId, propertyId: p.id, tenants: "Kit Young", rent: 1300, startOn: on(-200), depositPence: 150000, protectedOn: on(-195), depositScheme: "DPS 1", link: `/docs/files/${file}` } });

  const tenancy = (await read("tenancy", { tenancyId: t.id })) as { deposit: string; depositScheme: string; protectedOn: string; landlords: { name: string }[]; agreements: { kind: string; fileId: string; signedOn?: string }[] };
  assert.deepEqual([tenancy.deposit, tenancy.depositScheme, tenancy.protectedOn], ["£1,500", "DPS 1", addDays(londonDay(), -195)]);
  assert.deepEqual(tenancy.landlords.map((x) => x.name), ["Mina Hale"]);
  // The one that ended before this tenancy began isn't part of it.
  assert.deepEqual(tenancy.agreements.map((a) => [a.kind, a.fileId, a.signedOn]), [["TENANCY", file, undefined], ["MANAGED", file, addDays(londonDay(), -301)]]);
  assert.equal(((await read("landlords", { search: "07700 900399" })) as { total: number }).total, 1);
  assert.equal(((await read("ownership", { propertyId: p.id })) as { agreements: unknown[] }).agreements.length, 1);
  assert.equal(((await read("landlord", { landlordId: l.id })) as { agreements: unknown[] }).agreements.length, 2);
  assert.match((await onScreen(agencyId, `/legals/agreements/${now.id}`))!, /agreement with Mina Hale/);
  assert.match((await onScreen(agencyId, `/legals/${t.id}`))!, /Kit Young/);

  for (const [name, input] of [["tenancy", { tenancyId: t.id }], ["landlord", { landlordId: l.id }], ["ownership", { propertyId: p.id }]] as const) assert.deepEqual(await read(name, input, other), { error: "Not found" });
  assert.equal(((await read("landlords", {}, other)) as { total: number }).total, 0);
  assert.equal(await onScreen(other.agencyId, `/legals/landlords/${l.id}`), "Legals");
});
