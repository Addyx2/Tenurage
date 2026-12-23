import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";

import { Prisma, type User } from "@prisma/client";

import { prisma } from "@/lib/db";

import { canPay, lessVoucher, tellCharging } from "./billing";
import { choosePlan, paidByPayPal, payFor } from "./change";
import { confirmPayment, confirmsPayments, notReceived, owing, referenceOf, remindPayPal, usePayPalVoucher, waitingFor } from "./paypal";
import { freeForNow, payPalEmail, type PlanKey } from "./plans";
import { creditsUsed, spend, spent, standing } from "./usage";

// Paying by PayPal, by hand, against a real database: what's owed, that only a
// confirmed payment starts a plan, moving up and down, vouchers and reminders.

const slug = `paypal-${Date.now()}`;
let agencyId = "";
let by: User;
const now = (iso: string) => mock.timers.setTime(Date.parse(iso));
const agency = () => prisma.agency.findUniqueOrThrow({ where: { id: agencyId } });
const inbox = (title: RegExp) => prisma.inboxItem.findMany({ where: { agencyId } }).then((all) => all.filter((i) => title.test(i.title)));
const use = (pounds: number) => spend(agencyId, "swarmp", pounds / 1.6);
const day = (d: Date | null) => d?.toISOString().slice(0, 10);

before(async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-10T12:00:00Z") });
  const a = await prisma.agency.create({ data: { name: "Pay Pal Homes", slug, users: { create: { email: `${slug}@example.com`, passwordHash: "x", firstName: "Ada", lastName: "Min", role: "ADMIN" } } }, include: { users: true } });
  agencyId = a.id;
  by = a.users[0]!;
});
beforeEach(async () => {
  Object.assign(process.env, { PAYPAL_EMAIL: "pay@example.com", PAYMENTS_TEAM: ` ${slug.toUpperCase()}@example.com`, VOUCHERS: "PILOT:100:2, HALF:50:1, BAD:150:1", CHARGE_AGENCIES: "2027-01-10" });
  await prisma.planPayment.deleteMany({ where: { agencyId } });
  await prisma.creditUse.deleteMany({ where: { agencyId } });
  await prisma.inboxItem.deleteMany({ where: { agencyId } });
  await prisma.agency.update({ where: { id: agencyId }, data: { plan: "solo", meterLimit: null, creditsTold: null, payState: null, voucher: Prisma.DbNull, paidFrom: null, paidUntil: null, payTold: null, nextPlan: null, nextPlanFrom: null, creditsMonth: null, creditsGiven: null, freeUntil: null, createdAt: new Date("2027-01-10T12:00:00Z") } });
});
afterEach(() => {
  for (const k of ["PAYPAL_EMAIL", "PAYMENTS_TEAM", "VOUCHERS", "CHARGE_AGENCIES", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]) delete process.env[k];
});
after(async () => {
  mock.timers.reset();
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
});

/** Says it's sent, and it's found. */
async function pays(plan: PlanKey) {
  const o = owing(await agency(), plan);
  assert.ok(o, "there's something to pay");
  const r = await paidByPayPal(by, plan, o.pence);
  assert.ok(r.ok, JSON.stringify(r));
  if (o.pence) assert.ok(await confirmPayment((await waitingFor(agencyId))!.id, by.id));
  return o;
}

test("it's only for when Stripe isn't there, and charging still needs a day", () => {
  now("2027-03-01T12:00:00Z");
  assert.equal(freeForNow(), null);
  delete process.env.CHARGE_AGENCIES;
  assert.ok(freeForNow());
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "wh" });
  assert.equal(payPalEmail(), null);
});

test("only people named can confirm payments", () => {
  assert.ok(confirmsPayments(by));
  assert.ok(!confirmsPayments({ email: "someone@example.com" }));
  delete process.env.PAYMENTS_TEAM;
  assert.ok(!confirmsPayments(by));
  assert.ok(!confirmsPayments({ email: "" }));
});

test("a plan starts when the payment is found, and not when it's said to be sent", async () => {
  now("2027-04-16T12:00:00Z");
  await use(2);
  const go = await payFor(by, "mega");
  assert.ok(go.ok && go.url === "/accounts/billing/pay?plan=mega");
  assert.equal(owing(await agency(), "mega")!.pence, 6450);
  assert.equal((await paidByPayPal(by, "mega", 1)).ok, false, "not another amount");
  assert.equal((await paidByPayPal(by, "enterprise", 0)).ok, false);
  assert.ok((await paidByPayPal(by, "mega", 6450)).ok);
  assert.equal(standing(await agency()), "none");
  assert.equal((await paidByPayPal(by, "mega", 6450)).ok, false, "one at a time");
  const [told] = await inbox(/Check PayPal for £64.50 from Pay Pal Homes/);
  assert.ok(told!.body.includes(referenceOf(agencyId)));
  const p = (await waitingFor(agencyId))!;
  assert.deepEqual(await Promise.all([confirmPayment(p.id, by.id), confirmPayment(p.id, by.id)]).then((r) => r.sort()), [false, true]);
  const a = await agency();
  assert.deepEqual([a.plan, standing(a), day(a.paidUntil)], ["mega", "paid", "2027-05-01"]);
  const c = await creditsUsed(agencyId);
  assert.deepEqual([c.included, c.meterLimit], [32, 0], "half of the credits, on top of what was used, and no meter");
  await use(31);
  assert.match((await spent(agencyId))!, /used up/);
  assert.equal(await notReceived(p.id), false, "too late to say it isn't there");
});

test("one that can't be found is taken back, and can be said again", async () => {
  now("2027-04-01T12:00:00Z");
  await paidByPayPal(by, "solo", 4900);
  assert.ok(await notReceived((await waitingFor(agencyId))!.id));
  assert.equal((await inbox(/can't find your PayPal/)).length, 1);
  assert.equal(standing(await agency()), "none");
  await pays("solo");
  assert.equal(standing(await agency()), "paid");
});

test("the next month opens a week before, late is paid in full, and after 14 days it stops", async () => {
  now("2027-04-01T12:00:00Z");
  await pays("solo");
  now("2027-04-20T12:00:00Z");
  assert.equal(owing(await agency(), "solo"), null);
  assert.equal(await remindPayPal(10_000), 0);
  now("2027-04-26T12:00:00Z");
  assert.equal(await remindPayPal(10_000), 1);
  assert.equal(await remindPayPal(10_000), 0, "once");
  assert.equal((await inbox(/Pay for May 2027/)).length, 1);
  now("2027-05-03T12:00:00Z");
  assert.equal(standing(await agency()), "late");
  assert.equal(await remindPayPal(10_000), 1);
  assert.match((await inbox(/May 2027 isn't paid/))[0]!.body, /£49.00.*15 May 2027/);
  assert.equal(owing(await agency(), "solo")!.pence, 4900, "all of the month, because it never stopped");
  now("2027-05-16T12:00:00Z");
  assert.equal(standing(await agency()), "none");
  now("2027-05-03T12:00:00Z");
  await pays("solo");
  assert.equal(day((await agency()).paidUntil), "2027-06-01");
  assert.equal((await creditsUsed(agencyId)).included, 10);
  now("2027-05-28T12:00:00Z");
  await pays("solo");
  assert.equal(day((await agency()).paidUntil), "2027-07-01");
  assert.equal(owing(await agency(), "solo"), null, "one month ahead at most");
  assert.equal(owing(await agency(), "mega")!.pence, Math.round(8000 * (4 / 31) + 8000), "moving up covers the month already paid for too");
});

test("moving up pays the difference, and moving down waits until the month paid for is over", async () => {
  now("2027-04-01T12:00:00Z");
  await pays("mega");
  assert.ok((await choosePlan(by, "solo")).ok);
  let a = await agency();
  assert.deepEqual([a.plan, a.nextPlan, day(a.nextPlanFrom)], ["mega", "solo", "2027-05-01"]);
  assert.ok((await choosePlan(by, "mega")).ok);
  assert.equal((await agency()).nextPlan, null, "and can be undone");
  now("2027-04-16T12:00:00Z");
  const up = await choosePlan(by, "ultra");
  assert.ok(up.ok && up.url?.endsWith("plan=ultra"));
  assert.equal((await agency()).plan, "mega", "nothing moves until it's paid");
  assert.equal((await pays("ultra")).pence, 18500);
  a = await agency();
  assert.deepEqual([a.plan, day(a.paidUntil)], ["ultra", "2027-05-01"]);
  assert.equal((await creditsUsed(agencyId)).included, 60 + 95);
  await choosePlan(by, "solo");
  now("2027-04-28T12:00:00Z");
  assert.equal(owing(await agency(), "solo"), null);
  now("2027-05-01T12:00:00Z");
  assert.equal((await pays("solo")).pence, 4900);
  a = await agency();
  assert.deepEqual([a.plan, a.nextPlan], ["solo", null]);
});

test("a voucher takes its share off for its months, and once", async () => {
  now("2027-04-01T12:00:00Z");
  assert.equal((await usePayPalVoucher(by, "BAD")).ok, false);
  assert.equal((await usePayPalVoucher(by, "nope")).ok, false);
  assert.ok((await usePayPalVoucher(by, " half ")).ok);
  assert.equal((await usePayPalVoucher(by, "PILOT")).ok, false, "one at a time");
  assert.equal(lessVoucher(49, { code: "HALF", percent: 50, pence: null, ends: null }), 24.5);
  assert.equal((await pays("solo")).pence, 2450);
  now("2027-04-27T12:00:00Z");
  assert.equal(owing(await agency(), "solo")!.pence, 4900, "it was for one month");
  assert.match(JSON.stringify(await usePayPalVoucher(by, "HALF")), /used that voucher/);
});

test("a free pilot starts by itself, carries on without asking, then has to be paid for", async () => {
  now("2027-04-16T12:00:00Z");
  assert.ok((await usePayPalVoucher(by, "PILOT")).ok);
  const r = await paidByPayPal(by, "mega", 0);
  assert.ok(r.ok && r.started);
  assert.deepEqual([(await agency()).plan, standing(await agency())], ["mega", "paid"]);
  assert.equal((await inbox(/Check PayPal/)).length, 0);
  now("2027-04-28T12:00:00Z");
  await remindPayPal(10_000);
  assert.equal(day((await agency()).paidUntil), "2027-06-01");
  now("2027-05-28T12:00:00Z");
  await remindPayPal(10_000);
  assert.equal(day((await agency()).paidUntil), "2027-06-01", "it has run out");
  assert.match((await inbox(/Pay for June 2027/))[0]!.body, /£129.00/);
});

test("one already here keeps its free time, and can pay for the month after it", async () => {
  await prisma.agency.update({ where: { id: agencyId }, data: { createdAt: new Date("2026-12-20T12:00:00Z") } });
  now("2027-01-30T12:00:00Z");
  await tellCharging(10_000);
  assert.equal(day((await agency()).freeUntil), "2027-04-01");
  assert.equal(owing(await agency(), "solo"), null);
  assert.ok((await usePayPalVoucher(by, "HALF")).ok, "from when it first pays");
  now("2027-03-27T12:00:00Z");
  await remindPayPal(10_000);
  assert.equal((await inbox(/Pay for April 2027/)).length, 1);
  assert.equal((await pays("solo")).pence, 2450);
  assert.equal(standing(await agency()), "free");
  assert.equal((await choosePlan(by, "mega")).ok, false);
  now("2027-04-02T12:00:00Z");
  assert.equal(standing(await agency()), "paid");
  assert.equal((await creditsUsed(agencyId)).included, 10);
});

test("once Stripe is there, what was paid by PayPal runs out before a card is asked for", async () => {
  now("2027-04-01T12:00:00Z");
  await pays("solo");
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "wh" });
  assert.equal(standing(await agency()), "paid");
  assert.equal(canPay(await agency()), false);
  assert.equal((await choosePlan(by, "mega")).ok, false);
  now("2027-05-01T12:00:00Z");
  assert.equal(standing(await agency()), "late");
  assert.ok(canPay(await agency()));
});
