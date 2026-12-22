import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { OPT_WORD, stoppedTextsAt } from "@/lib/linkbot/sms";
import { runChange } from "@/lib/office";
import { personByKey, personByPhone } from "@/lib/push/people";
import { receiveEnquiry } from "@/lib/reception/enquiries";
import type { Actor } from "@/lib/swarmp/action";

import { dropIfUnused, saveContact, stillNeeded } from "./contacts";
import { agreedApplicants, mayMarketTo, setMarketing } from "./marketing";
import { directory, searchPeople } from "./people";
import { copyFor, erase } from "./rights";

// The Directory against a real database: who's in it, who Reception adds, and
// that a copy and an erasure cover one person and nobody else.

let by: Actor;
let other: Actor;
let propertyId = "";
const PHONE = "+447700900850";

async function office(name: string): Promise<Actor> {
  const { id: agencyId } = await prisma.agency.create({ data: { name, slug: `${name.toLowerCase()}-${Date.now()}` } });
  const u = await prisma.user.create({ data: { agencyId, email: `${name.toLowerCase()}-${Date.now()}@contract.test`, passwordHash: "x", firstName: "Sam", lastName: name, role: "ADMIN", mobile: "+447700900800" } });
  return { id: u.id, email: u.email, agencyId, firstName: "Sam", lastName: name, role: "ADMIN" };
}
const all = () => directory(by.agencyId);
const named = async (name: string) => (await all()).find((p) => p.name === name);
const applicant = (data: object) => prisma.applicant.create({ data: { agencyId: by.agencyId, firstName: "Ana", lastName: "Cole", market: "LET", maxPrice: 1500, ...data } });
const enquire = (e: object) => receiveEnquiry(by.agencyId, { source: "phone", message: "Hello there", ...e });
const contact = (values: Record<string, string>, who = by) => saveContact(who, { name: "Jo Field", kind: "neighbour", source: "They rang", ...values });

before(async () => {
  by = await office("Directory");
  other = await office("Neighbours");
  const agencyId = by.agencyId;
  propertyId = (await prisma.property.create({ data: { agencyId, address: "1 Test Street, Bristol", postcode: "BS6 6AL", market: "LET", bedrooms: 2, price: 1400 } })).id;
  await prisma.landlord.create({ data: { agencyId, name: "Lena Lord", phone: "+447700900860", email: "lena@example.com" } });
  await prisma.tenancy.create({ data: { agencyId, propertyId, tenants: "Grace Lin and Owen Price", phone: "+447700900861", rent: 1400, startOn: new Date("2026-01-01") } });
  await prisma.partner.create({ data: { agencyId, name: "Pipe Works", kind: "contractor", trade: "Plumber", phone: "+447700900862" } });
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [by.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
});

test("whoever gets in touch is added once, and people the agency knows aren't", async () => {
  const first = await enquire({ phone: PHONE });
  assert.ok(first.contactId);
  const again = await enquire({ phone: "07700 900850", name: "Mia Stone", email: "Mia@Example.com" });
  assert.equal(again.contactId, first.contactId);
  assert.deepEqual(await prisma.contact.findUnique({ where: { id: first.contactId! }, select: { name: true, email: true, source: true } }), { name: "Mia Stone", email: "mia@example.com", source: "Phone call" });
  const third = await enquire({ email: "mia@example.com", source: "email" });
  assert.deepEqual([third.contactId, third.name], [first.contactId, "Mia Stone"]);

  const landlord = await enquire({ phone: "+447700900860" });
  assert.deepEqual([landlord.contactId, landlord.name], [null, "Lena Lord"]);
  const colleague = await enquire({ phone: "+447700900800" });
  assert.equal(colleague.contactId, null);
  const nobody = await enquire({ name: "Walk In" });
  assert.equal(nobody.contactId, null);
  assert.equal(await prisma.contact.count({ where: { agencyId: by.agencyId } }), 1);
  assert.equal((await directory(other.agencyId)).length, 0);
});

test("two texts at the same moment make one person", async () => {
  const phone = "+447700900851";
  const both = await Promise.all([1, 2, 3].map(() => enquire({ phone })));
  assert.equal(new Set(both.map((e) => e.contactId)).size, 1);
});

test("someone with no listing is looking, and an applicant once they're on one", async () => {
  const a = await applicant({ firstName: "Noah", lastName: "West", phone: "+447700900852" });
  assert.equal((await named("Noah West"))!.held[0]!.role, "Looking to rent, no listing yet");
  await prisma.listingApplicant.create({ data: { propertyId, applicantId: a.id } });
  assert.deepEqual([(await named("Noah West"))!.held[0]!.role, (await named("Noah West"))!.held[0]!.group], ["Applicant", "applicants"]);
});

test("Swarmp Push knows people from the Directory, by number and by link", async () => {
  const tenant = await personByPhone(by.agencyId, "07700 900861");
  assert.deepEqual([tenant!.name, tenant!.role], ["Grace Lin and Owen Price", "Tenant at 1 Test Street"]);
  const mia = (await named("Mia Stone"))!;
  const p = await personByKey(by.agencyId, mia.key.replace("-", ":"));
  assert.deepEqual([p!.name, p!.role, p!.phone, p!.directory], ["Mia Stone", "Enquirer", PHONE, mia.key]);
  assert.equal(await personByKey(other.agencyId, mia.key), null);
  assert.deepEqual(searchPeople(await all(), "0770 090 0850").map((x) => x.name), ["Mia Stone"]);
  assert.deepEqual(searchPeople(await all(), "plumber").map((x) => x.name), ["Pipe Works"]);
});

test("adding someone by hand needs a way to reach them, where they came from, and how they agreed to marketing", async () => {
  const bad = async (values: Record<string, string>, why: RegExp) => {
    const r = await contact(values);
    assert.ok(!r.ok && why.test(r.error), JSON.stringify(r));
  };
  await bad({}, /phone number or an email/);
  await bad({ phone: "07700 900853", source: "" }, /where you got/);
  await bad({ phone: "07700 900853", marketing: "on" }, /how they agreed/);
  await bad({ phone: PHONE }, /already in the Directory/);
  await bad({ name: "Lena Lord", email: "LENA@example.com" }, /already in the Directory/);
  const r = await contact({ phone: "07700 900853", marketing: "on", marketingHow: "Website form" });
  assert.ok(r.ok);
  const saved = await prisma.contact.findUniqueOrThrow({ where: { id: r.id } });
  assert.ok(saved.marketingAt);
  // Editing something else leaves it as it was.
  const edit = { recordId: r.id, phone: "07700 900853" };
  assert.ok((await contact({ ...edit, notes: "Rings on Fridays" })).ok);
  assert.deepEqual((await prisma.contact.findUniqueOrThrow({ where: { id: r.id } })).marketingAt, saved.marketingAt);
  assert.ok(!(await contact(edit, other)).ok, "another agency");
});

test("agreeing to marketing counts for all of someone's records, and so does changing their mind", async () => {
  const phone = "+447700900857";
  const a = await applicant({ firstName: "Kit", lastName: "Vale", phone });
  const c = await prisma.contact.create({ data: { agencyId: by.agencyId, name: "Kit Vale", phone } });
  const key = `applicant-${a.id}`;
  assert.equal(await mayMarketTo(by.agencyId, key), false);
  assert.ok(!(await setMarketing(by, key, "  ")).ok, "needs how");
  assert.ok(!(await setMarketing(other, key, "Website form")).ok, "another agency");
  assert.ok((await setMarketing(by, key, "Website form")).ok);
  assert.equal(await mayMarketTo(by.agencyId, `contact-${c.id}`), true);
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: c.id } })).marketingHow, "Website form");
  assert.equal(await mayMarketTo(other.agencyId, key), false);
  assert.ok((await agreedApplicants(by.agencyId)).has(a.id));
  assert.ok((await setMarketing(by, `contact-${c.id}`, null)).ok);
  assert.equal(await mayMarketTo(by.agencyId, key), false);
  await prisma.applicant.delete({ where: { id: a.id } });
  await prisma.contact.delete({ where: { id: c.id } });
});

test("Swarmp can add and correct someone, and can't touch another agency's", async () => {
  const ctx = { agencyId: by.agencyId, user: by };
  const r = await runChange("add_contact", { name: "Ola Berg", phone: "07700 900854", source: "Rang the office" }, ctx);
  assert.ok(r.ok, r.message);
  assert.ok((await runChange("update_contact", { contactId: r.id, email: "ola@example.com" }, ctx)).ok);
  assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: r.id } })).source, "Rang the office");
  assert.ok(!(await runChange("update_contact", { contactId: r.id, email: "x@example.com" }, { agencyId: other.agencyId, user: other })).ok);
});

test("someone nobody has heard from for a year is due a check until the office says they're needed", async () => {
  const old = new Date(Date.now() - 400 * 86_400_000);
  await prisma.contact.create({ data: { agencyId: by.agencyId, name: "Old Hand", phone: "+447700900855", checkedAt: old, createdAt: old } });
  const p = (await named("Old Hand"))!;
  assert.ok(p.due);
  assert.ok(!(await named("Lena Lord"))!.due);
  assert.ok((await stillNeeded(by, p.key)).ok);
  assert.ok(!(await named("Old Hand"))!.due);
});

test("deleting an enquiry takes with it someone only Reception added", async () => {
  const e = await enquire({ phone: "+447700900856" });
  await dropIfUnused(by.agencyId, e.contactId);
  assert.equal(await prisma.contact.count({ where: { id: e.contactId! } }), 1);
  await prisma.enquiry.delete({ where: { id: e.id } });
  await dropIfUnused(by.agencyId, e.contactId);
  assert.equal(await prisma.contact.count({ where: { id: e.contactId! } }), 0);
});

test("a copy has everything about one person, and nothing about anyone else", async () => {
  const mia = (await named("Mia Stone"))!;
  await prisma.smsMessage.create({ data: { agencyId: by.agencyId, direction: "IN", phone: PHONE, body: "It's Mia, is it free?", status: "RECEIVED" } });
  const text = (await copyFor(by, mia.key))!;
  for (const part of ["Mia Stone", "07700 900850", "mia@example.com", "Where the details came from: Phone call", "Agreed to marketing texts: No", "They said: Hello there", "It's Mia, is it free?"]) assert.ok(text.includes(part), part);
  assert.ok(!/Lena|Grace|Noah/.test(text));
  assert.equal(await copyFor(other, mia.key), null);
});

test("erasing someone removes all of it, and keeps their STOP", async () => {
  const mia = (await named("Mia Stone"))!;
  const a = await applicant({ firstName: "Mia", lastName: "Stone", phone: PHONE, smsOptOutAt: new Date() });
  await prisma.smsMessage.create({ data: { agencyId: by.agencyId, applicantId: a.id, direction: "OUT", phone: PHONE, body: "Hi Mia", status: "SENT" } });
  const deal = (stage: string) => prisma.deal.create({ data: { agencyId: by.agencyId, propertyId, applicantId: a.id, market: "LET", name: "Mia Stone", phone: PHONE, amount: 1300, stage, offeredOn: new Date() } });
  const [lost, won] = [await deal("DECLINED"), await deal("COMPLETED")];
  assert.ok(!(await erase(other, mia.key)).ok);
  const before = (await all()).length;
  assert.ok((await erase(by, mia.key)).ok);
  assert.equal((await all()).length, before - 1);
  assert.equal(await prisma.enquiry.count({ where: { agencyId: by.agencyId, phone: PHONE } }), 0);
  assert.deepEqual((await prisma.smsMessage.findMany({ where: { agencyId: by.agencyId, phone: PHONE } })).map((m) => [m.body, m.code]), [["STOP", OPT_WORD]]);
  assert.ok(await stoppedTextsAt(by.agencyId, PHONE));
  assert.deepEqual((await Promise.all([lost, won].map((d) => prisma.deal.findUniqueOrThrow({ where: { id: d.id } })))).map((d) => d.name), ["Someone", "Mia Stone"]);
  assert.ok(!JSON.stringify(await prisma.auditEvent.findMany({ where: { agencyId: by.agencyId } })).includes("Mia"));
});

test("a tenant can't be erased, and someone sharing a number keeps their texts", async () => {
  assert.ok(!(await erase(by, (await named("Grace Lin and Owen Price"))!.key)).ok);
  const phone = "+447700900857";
  const [x, y] = [await applicant({ firstName: "Xan", phone }), await applicant({ firstName: "Yve", phone })];
  await prisma.smsMessage.create({ data: { agencyId: by.agencyId, applicantId: y.id, direction: "IN", phone, body: "From Yve", status: "RECEIVED" } });
  await prisma.smsMessage.create({ data: { agencyId: by.agencyId, direction: "IN", phone, body: "Whose?", status: "RECEIVED" } });
  assert.ok((await erase(by, `applicant-${x.id}`)).ok);
  assert.deepEqual((await prisma.smsMessage.findMany({ where: { agencyId: by.agencyId, phone } })).map((m) => m.body).sort(), ["From Yve", "Whose?"]);
  assert.ok(await prisma.applicant.findUnique({ where: { id: y.id } }));
});
