import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { calendarItems } from "@/lib/calendar";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { personByPhone } from "@/lib/push/people";
import { addDays, londonDay, londonTime } from "@/lib/time";

import { readAgreement, readOwnership } from "./owner-forms";
import { archiveLandlord, endAgreement, ownerItems, saveAgreement, saveOwnership } from "./owners-store";

// Who owns a property and what's agreed with them, against a real database:
// shares always add up, one agreement at a time, and agencies never touch
// each other's.

const today = londonDay();
const on = (n: number) => addDays(today, n);
let agencyId = "";
let otherAgencyId = "";
let flat = "";
let ann = "";
let ben = "";
let stranger = "";

const own = (rows: [string, string][], values: Record<string, string> = {}) => {
  const r = readOwnership(values, rows.map(([landlordId, share]) => ({ landlordId, share })), today);
  assert.ok(r.data, r.error);
  return saveOwnership(agencyId, flat, r.data, r.owners);
};
const terms = (startOn: string, extra: Record<string, string> = {}) => {
  const r = readAgreement({ kind: "MANAGED", startOn, signedOn: today, fee: "12", ...extra }, "LET", today);
  assert.ok(r.data, r.error);
  return r.data;
};
const agree = (startOn: string, about: { id?: string; landlordId?: string } = {}) => saveAgreement(agencyId, { propertyId: flat, landlordId: ann, ...about }, terms(startOn));
const shares = async () => (await prisma.ownershipShare.findMany({ where: { ownership: { propertyId: flat } } })).reduce((a, s) => a + s.shareBp, 0);

before(async () => {
  agencyId = (await prisma.agency.create({ data: { name: "Owner Lettings", slug: `owners-${Date.now()}` } })).id;
  otherAgencyId = (await prisma.agency.create({ data: { name: "Other Lettings", slug: `owners-other-${Date.now()}` } })).id;
  flat = (await prisma.property.create({ data: { agencyId, market: "LET", address: "1 Owner Road, Bristol", postcode: "BS6 6AL", price: 1200 } })).id;
  const add = async (agency: string, name: string, phone?: string) => (await prisma.landlord.create({ data: { agencyId: agency, name, phone } })).id;
  ann = await add(agencyId, "Ann Lee", "+447700900411");
  ben = await add(agencyId, "Ben Ito");
  stranger = await add(otherAgencyId, "Someone Else");
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, otherAgencyId] } } });
  await prisma.$disconnect();
});

test("a property with nothing recorded shows as needing an owner and an agreement", async () => {
  const items = (await ownerItems(agencyId)).filter((i) => i.status.state === "missing").map((i) => i.label);
  assert.ok(items.includes("Owner"));
  assert.ok(items.includes("Agreement"));
});

test("saving owners replaces them all, even when two people save at once", async () => {
  assert.ok((await own([[ann, ""]])).ok);
  assert.equal(await shares(), 10_000);
  const both = await Promise.all([own([[ann, "70"], [ben, "30"]], { held: "COMMON" }), own([[ann, ""], [ben, ""]])]);
  assert.ok(both.every((r) => r.ok));
  assert.equal(await shares(), 10_000);
  assert.equal(await prisma.ownership.count({ where: { propertyId: flat } }), 1);
});

test("another agency's landlords and properties are refused", async () => {
  assert.equal((await own([[stranger, ""]])).ok, false);
  assert.equal((await agree(today, { landlordId: stranger })).ok, false);
  const r = readOwnership({}, [{ landlordId: stranger, share: "" }], today);
  assert.equal((await saveOwnership(otherAgencyId, flat, r.data!, r.owners!)).ok, false);
  assert.equal((await saveAgreement(otherAgencyId, { propertyId: flat, landlordId: stranger }, terms(today))).ok, false);
  assert.equal((await archiveLandlord(agencyId, stranger)).ok, false);
});

test("one agreement at a time, and a new one can follow the day after", async () => {
  const two = await Promise.all([agree(on(-100)), agree(on(-100))]);
  assert.equal(two.filter((r) => r.ok).length, 1);
  const first = two.find((r) => r.ok)!;
  assert.ok(first.ok);
  assert.equal((await agree(on(20))).ok, false);
  assert.equal((await endAgreement(agencyId, first.id, toDate(on(-101)))).ok, false);
  assert.equal((await endAgreement(otherAgencyId, first.id, toDate(on(19)))).ok, false);
  assert.ok((await endAgreement(agencyId, first.id, toDate(on(19)))).ok);
  assert.equal((await agree(on(19))).ok, false);
  const next = await agree(on(20));
  assert.ok(next.ok);
  // The first can't run on into the one that follows, nor the second reach back into it.
  assert.equal((await endAgreement(agencyId, first.id, null)).ok, false);
  assert.equal((await endAgreement(agencyId, first.id, toDate(on(25)))).ok, false);
  assert.equal((await agree(on(10), { id: next.id })).ok, false);
  assert.ok((await agree(on(30), { id: next.id })).ok);
});

test("a landlord can't be archived while they own a property or have an agreement", async () => {
  const r = await archiveLandlord(agencyId, ann);
  assert.equal(r.ok, false);
  await own([[ben, ""]]);
  assert.match(((await archiveLandlord(agencyId, ann)) as { error: string }).error, /agreement/);
  for (const a of await prisma.agreement.findMany({ where: { agencyId } })) await prisma.agreement.update({ where: { id: a.id }, data: { startOn: toDate(on(-100))!, endedOn: toDate(on(-1)) } });
  assert.ok((await archiveLandlord(agencyId, ann)).ok);
  await prisma.landlord.update({ where: { id: ann }, data: { archivedAt: null } });
});

test("rent collected for a joint owner abroad counts, whoever signed", async () => {
  await own([[ann, ""], [ben, ""]]);
  await prisma.landlord.update({ where: { id: ben }, data: { abroad: true } });
  const tax = async () => (await ownerItems(agencyId)).find((i) => i.key === `${ben}-tax`)?.status.state;
  assert.equal(await tax(), "none");
  const a = await agree(today);
  assert.ok(a.ok);
  assert.equal(await tax(), "missing");
  await prisma.agreement.update({ where: { id: a.id }, data: { kind: "LET_ONLY" } });
  assert.equal(await tax(), "none");
});

test("a legal record's next date is in the Calendar until it's closed", async () => {
  const m = await prisma.legalMatter.create({ data: { agencyId, kind: "court", title: "Claim for rent", nextOn: toDate(on(3)), nextWhat: "Hearing" } });
  const seen = async () => (await calendarItems(agencyId, londonTime(on(3))!, londonTime(on(4))!)).filter((i) => i.key === `legal-${m.id}`).map((i) => [i.title, i.href]);
  assert.deepEqual(await seen(), [["Hearing", `/legals/other/${m.id}`]]);
  await prisma.legalMatter.update({ where: { id: m.id }, data: { closedOn: toDate(today) } });
  assert.deepEqual(await seen(), []);
});

test("Swarmp Push knows a landlord by their number", async () => {
  const p = await personByPhone(agencyId, "07700 900411");
  assert.equal(p?.name, "Ann Lee");
  assert.equal(p?.role, "Landlord");
  assert.notEqual((await personByPhone(otherAgencyId, "07700 900411"))?.role, "Landlord");
});
