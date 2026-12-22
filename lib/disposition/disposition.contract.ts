import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { finishNotice, legalItems } from "@/lib/legals/store";
import { addDays, londonDay } from "@/lib/time";

import { stepsDone } from "./rules";
import { acceptDeal, closeDeal, completeDeal, recordDeal, setStep } from "./store";

// Offers through to a tenancy, against a real database: one agreed at a time,
// the property and applicant follow, and agencies never touch each other's.

let agencyId = "";
let otherAgencyId = "";
let flat = "";
let house = "";
let applicantId = "";
const today = londonDay();
const offeredOn = toDate(today)!;
const status = async (id: string) => (await prisma.property.findUniqueOrThrow({ where: { id } })).status;
const stage = async (id: string) => (await prisma.deal.findUniqueOrThrow({ where: { id } })).stage;
const applicantStage = async () => (await prisma.applicant.findUniqueOrThrow({ where: { id: applicantId } })).offerStage;
const offer = async (propertyId: string, name: string, amount: number, extra = {}) => {
  const r = await recordDeal(agencyId, { propertyId, name, amount, offeredOn, ...extra });
  assert.ok(r.ok);
  return r.deal.id;
};

before(async () => {
  agencyId = (await prisma.agency.create({ data: { name: "Offer Lettings", slug: `offers-${Date.now()}` } })).id;
  otherAgencyId = (await prisma.agency.create({ data: { name: "Other Lettings", slug: `offers-other-${Date.now()}` } })).id;
  flat = (await prisma.property.create({ data: { agencyId, market: "LET", address: "1 Test Road, Bristol", postcode: "BS6 6AL", price: 1200 } })).id;
  house = (await prisma.property.create({ data: { agencyId, market: "SALE", address: "2 Test Road, Bristol", postcode: "BS6 6AL", price: 300000 } })).id;
  applicantId = (await prisma.applicant.create({ data: { agencyId, firstName: "Ann", lastName: "Lee", market: "SALE", maxPrice: 400000 } })).id;
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, otherAgencyId] } } });
  await prisma.$disconnect();
});

test("an offer over the advertised rent is refused, even if the rent drops after it came in", async () => {
  const over = await recordDeal(agencyId, { propertyId: flat, name: "Bo", amount: 1300, offeredOn });
  assert.equal(over.ok, false);
  const id = await offer(flat, "Bo", 1200);
  await prisma.property.update({ where: { id: flat }, data: { price: 1100 } });
  assert.equal((await acceptDeal(agencyId, id)).ok, false);
  await prisma.property.update({ where: { id: flat }, data: { price: 1200 } });
  await closeDeal(agencyId, id, "WITHDRAWN", "");
  assert.equal(await stage(id), "WITHDRAWN");
  assert.equal(await status(flat), "AVAILABLE");
});

test("two people accepting at once agree one offer; falling through puts it back on the market", async () => {
  const a = await offer(house, "Ann Lee", 295000, { applicantId });
  const b = await offer(house, "Cy", 305000);
  assert.equal(await applicantStage(), "OFFER");
  const both = await Promise.all([acceptDeal(agencyId, a), acceptDeal(agencyId, b)]);
  assert.equal(both.filter((r) => r.ok).length, 1);
  assert.equal(await status(house), "UNDER_OFFER");
  const [won, lost] = both[0]!.ok ? [a, b] : [b, a];
  assert.deepEqual([await stage(won), await stage(lost)], ["ACCEPTED", "OFFERED"]);
  await closeDeal(agencyId, won, "WITHDRAWN", "Survey");
  assert.equal(await stage(won), "FALLEN_THROUGH");
  assert.equal(await status(house), "AVAILABLE");
  await closeDeal(agencyId, lost, "DECLINED", "");
  assert.equal(await applicantStage(), null);
});

test("steps ticked at the same time are both kept", async () => {
  const id = await offer(house, "Ann Lee", 298000, { applicantId });
  assert.equal((await setStep(agencyId, id, "funds", today)).ok, false, "not before it's accepted");
  await acceptDeal(agencyId, id);
  await Promise.all([setStep(agencyId, id, "funds", today), setStep(agencyId, id, "identity", today), setStep(agencyId, id, "survey", today)]);
  await setStep(agencyId, id, "survey", null);
  assert.equal((await setStep(agencyId, id, "keys", today)).ok, false, "a let's step");
  assert.deepEqual(stepsDone((await prisma.deal.findUniqueOrThrow({ where: { id } })).steps), { funds: today, identity: today });

  const waiting = await offer(house, "Di", 290000);
  assert.equal((await completeDeal(otherAgencyId, id)).ok, false);
  assert.equal((await completeDeal(agencyId, id)).ok, true);
  assert.equal(await status(house), "SOLD");
  assert.equal(await stage(waiting), "DECLINED");
  assert.equal(await applicantStage(), "AGREED");
});

test("a rent increase changes the rent once its day comes, and only once", async () => {
  const t = await prisma.tenancy.create({ data: { agencyId, propertyId: flat, tenants: "Ed", rent: 1200, startOn: toDate(addDays(today, -500))! } });
  const notice = (effective: string) => prisma.legalNotice.create({ data: { agencyId, tenancyId: t.id, kind: "RENT", newRent: 1260, servedOn: toDate(addDays(today, -70))!, effectiveOn: toDate(effective)! } });
  const early = await notice(addDays(today, 1));
  assert.equal(await finishNotice(agencyId, early.id), false);
  const due = await notice(today);
  assert.equal(await finishNotice(otherAgencyId, due.id), false);
  const twice = await Promise.all([finishNotice(agencyId, due.id), finishNotice(agencyId, due.id)]);
  assert.equal(twice.filter(Boolean).length, 1);
  const after = await prisma.tenancy.findUniqueOrThrow({ where: { id: t.id } });
  assert.equal(after.rent, 1260);
  assert.equal(after.rentChangedOn?.toISOString().slice(0, 10), today);
  assert.deepEqual(await legalItems(otherAgencyId), []);
  assert.ok((await legalItems(agencyId)).some((i) => i.key === early.id));
});

test("a tenant's notice ends the tenancy on its date and closes what else was open", async () => {
  const t = await prisma.tenancy.findFirstOrThrow({ where: { agencyId } });
  const n = await prisma.legalNotice.create({ data: { agencyId, tenancyId: t.id, kind: "TENANT", servedOn: toDate(addDays(today, -62))!, effectiveOn: toDate(addDays(today, -1))! } });
  assert.equal(await finishNotice(agencyId, n.id), true);
  assert.equal((await prisma.tenancy.findUniqueOrThrow({ where: { id: t.id } })).endOn?.toISOString().slice(0, 10), addDays(today, -1));
  assert.equal(await prisma.legalNotice.count({ where: { tenancyId: t.id, status: "OPEN" } }), 0);
  assert.deepEqual(await legalItems(agencyId), []);
});
