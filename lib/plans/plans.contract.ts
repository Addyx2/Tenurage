import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { User } from "@prisma/client";

import { prisma } from "@/lib/db";
import { importProperties } from "@/lib/import";
import { startCampaign } from "@/lib/linkbot/campaign";
import { saveProperty } from "@/lib/properties";
import { personByPhone } from "@/lib/push/people";
import { textPerson } from "@/lib/push/push";
import { allSkills, saveSkill, skillsOn } from "@/lib/skills/store";
import { addMember, setAccess } from "@/lib/team";
import { londonDay } from "@/lib/time";

import { choosePlan, setMeterLimit } from "./change";
import { creditsRestart, creditsUsed, full, noRoomBack, spend, spent, storageLimit } from "./usage";

// Plans against a real database: what each has room for, credits running out,
// the meter and its limit, who's told, and moving between plans.

const slug = `plans-${Date.now()}`;
let agencyId = "";
let by: User;
const home = (n: number) => ({ market: "LET", address: `${n} Test Road, Bristol`, postcode: "BS6 5QX", kind: "flat", bedrooms: "1", price: "900", summary: "", features: "" });
const person = (n: number) => ({ firstName: "New", lastName: `Person${n}`, email: `p${n}-${slug}@example.com`, role: "NEGOTIATOR" });
/** Something that takes this many pounds of credits. */
const use = (pounds: number) => spend(agencyId, "swarmp", pounds / 1.6);
const inbox = () => prisma.inboxItem.findMany({ where: { agencyId, href: "/accounts/billing" }, orderBy: { createdAt: "asc" } });

before(async () => {
  const a = await prisma.agency.create({ data: { name: "Plans", slug, users: { create: { email: `${slug}@example.com`, passwordHash: "x", firstName: "Ada", lastName: "Min", role: "ADMIN" } } }, include: { users: true } });
  agencyId = a.id;
  by = a.users[0]!;
});
afterEach(() => {
  for (const k of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CHARGE_AGENCIES"]) delete process.env[k];
});
after(async () => {
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
});

test("a new agency is on Solo: one person, and five properties", async () => {
  assert.equal((await prisma.agency.findUniqueOrThrow({ where: { id: agencyId } })).plan, "solo");
  const more = await addMember(by, person(1));
  assert.ok(!more.ok && more.error.includes("room for 1 person") && more.error.includes("Cornerstone Mega"));
  for (let i = 1; i <= 5; i++) assert.ok((await saveProperty(by, home(i))).ok);
  const sixth = await saveProperty(by, home(6));
  assert.ok(!sixth.ok && sixth.error.includes("room for 5 properties"));
  const one = await prisma.property.findFirstOrThrow({ where: { agencyId } });
  assert.ok((await saveProperty(by, { ...home(1), recordId: one.id, price: "950" })).ok, "the ones there can still be changed");
});

test("a sold property leaves room, and can't come back without it", async () => {
  const p = await prisma.property.findFirstOrThrow({ where: { agencyId } });
  await prisma.property.update({ where: { id: p.id }, data: { status: "SOLD" } });
  const r = await importProperties(agencyId, "Address,Postcode,Rent\n7 Test Road,BS6 5QX,900\n8 Test Road,BS6 5QX,900\n1 Test Road Bristol,BS6 5QX,900\n", "LET");
  assert.ok(r.ok);
  assert.deepEqual([r.added, r.leftOut?.count], [1, r.already ? 1 : 2]);
  assert.match(r.leftOut!.why, /Cornerstone Mega has room for 50/);
  assert.match((await noRoomBack(agencyId, p.id, "AVAILABLE"))!, /room for 5/);
  assert.equal(await noRoomBack(agencyId, p.id, "WITHDRAWN"), null);
});

test("moving up makes room, and moving down waits until things fit", async () => {
  assert.ok((await choosePlan(by, "mega")).ok);
  assert.equal(await full(agencyId, "properties"), null);
  const m = await addMember(by, person(1));
  assert.ok(m.ok);
  const down = await choosePlan(by, "solo");
  assert.ok(!down.ok && down.error.includes("2 people"));
  await setAccess(by, m.id, "deactivate");
  assert.ok((await choosePlan(by, "solo")).ok);
  const back = await setAccess(by, m.id, "reactivate");
  assert.ok(!back.ok, "nobody comes back past the limit");
  assert.equal((await choosePlan(by, "enterprise")).ok, false);
  assert.equal(await prisma.auditEvent.count({ where: { agencyId, action: "plan.change" } }), 2);
});

test("an agency's own skills rest on Solo, and ready-made ones carry on", async () => {
  const mine = { name: "Our way", about: "When asked", steps: "Do it", pages: [] };
  assert.equal((await saveSkill(by, mine)).ok, false);
  await choosePlan(by, "mega");
  assert.ok((await saveSkill(by, mine)).ok);
  assert.ok((await skillsOn(agencyId)).some((s) => s.name === "Our way"));
  await choosePlan(by, "solo");
  assert.ok((await allSkills(agencyId)).some((s) => s.name === "Our way"), "it's kept");
  const on = await skillsOn(agencyId);
  assert.ok(on.length && on.every((s) => s.ready));
  const ready = on[0]!;
  assert.ok((await saveSkill(by, { ...ready, steps: "Ours" })).ok);
});

test("while it's free, Swarmp stops when the credits run out, and admins are told once at each step", async () => {
  await use(7);
  assert.equal((await inbox()).length, 0);
  await use(1.5);
  await use(0.1);
  assert.deepEqual((await inbox()).map((i) => i.title), ["Most of this month's Swarmp credits are used"]);
  assert.equal(await spent(agencyId), null);
  await use(2);
  assert.match((await spent(agencyId))!, /used up\. They start again on/);
  assert.equal((await inbox()).at(-1)!.title, "Swarmp has stopped for this month");
  const c = await creditsUsed(agencyId);
  assert.deepEqual([c.included, c.metered, c.meterLimit], [10, 0, 0]);
  assert.equal(c.by[0]!.times, 4);
  assert.equal(await storageLimit(agencyId), 5 * 1024 ** 3);
});

test("with no credits the office can't start a text or a campaign", async () => {
  const who = (await personByPhone(agencyId, "+447700900123", "Pat"))!;
  assert.match((await textPerson(agencyId, who, "Hello", { id: by.id, firstName: "Ada" })).reason!, /this month's limit/);
  // Swarmp's own confirmations get past it, and only stop because there's no phone line here.
  assert.match((await textPerson(agencyId, who, "Booked")).reason!, /isn't set up/);
  const p = await prisma.property.findFirstOrThrow({ where: { agencyId, status: "AVAILABLE" } });
  assert.equal((await startCampaign(agencyId, p.id, by.id)).ok, false);
});

test("once agencies are charged, the meter runs past the credits and stops at the limit", async () => {
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", CHARGE_AGENCIES: "2026-12-01" });
  await prisma.agency.update({ where: { id: agencyId }, data: { payState: "active", paidFrom: new Date("2026-12-01"), createdAt: new Date("2026-12-02") } });
  assert.equal(await spent(agencyId), null, "Solo's limit is £49 until they say");
  await use(5);
  const c = await creditsUsed(agencyId);
  assert.equal(c.meterLimit, 49);
  assert.ok(Math.abs(c.metered - 5.6) < 0.001, String(c.metered));
  assert.equal((await setMeterLimit(by, "-1")).ok, false);
  assert.equal((await setMeterLimit(by, "5001")).ok, false);
  assert.ok((await setMeterLimit(by, "6")).ok);
  await use(1);
  assert.match((await spent(agencyId))!, /limit of £6/);
  await prisma.agency.update({ where: { id: agencyId }, data: { payState: null, paidFrom: null } });
});

test("credits are counted by calendar month", async () => {
  await prisma.creditUse.updateMany({ where: { agencyId }, data: { day: new Date("2020-01-15") } });
  assert.equal((await creditsUsed(agencyId)).used, 0);
  assert.equal(await spent(agencyId), null);
  assert.equal(creditsRestart("2026-12-22"), "1 January");
  assert.equal(creditsRestart("2027-01-31"), "1 February");
  assert.match(londonDay(), /^\d{4}-/);
});
