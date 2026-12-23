import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";

import { Prisma, type User } from "@prisma/client";
import Stripe from "stripe";

import { POST } from "@/app/api/webhooks/stripe/route";
import { prisma } from "@/lib/db";
import { saveProperty } from "@/lib/properties";

import { backFromStripe, costToMove, hear, manage, movePlan, nextBill, startPaying, sync, tellCharging, useStripe, useVoucher } from "./billing";
import { choosePlan, payFor, setMeterLimit } from "./change";
import { freeForNow, PLANS, type PlanKey } from "./plans";
import { creditsUsed, full, spend, spent, standing, storageLimit } from "./usage";

// Paying for a plan, against a real database and a stand-in for Stripe that
// keeps what it's told: starting part of the way through a month, moving up and
// down, the meter going on the right bill once, failed payments and stopping.

const slug = `billing-${Date.now()}`;
let agencyId = "";
let by: User;
const now = (iso: string) => mock.timers.setTime(Date.parse(iso));
const secs = (iso: string) => Date.parse(iso) / 1000;
const use = (pounds: number) => spend(agencyId, "swarmp", pounds / 1.6);
const agency = () => prisma.agency.findUniqueOrThrow({ where: { id: agencyId } });
const inbox = (title: RegExp) => prisma.inboxItem.findMany({ where: { agencyId } }).then((all) => all.filter((i) => title.test(i.title)));
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.011, `${a} is ${b}`);
const home = (n: number) => ({ market: "LET", address: `${n} Bill Road, Bristol`, postcode: "BS6 5QX", kind: "flat", bedrooms: "1", price: "900", summary: "", features: "" });

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Remembers what it was asked, and answers with only what the code reads. */
function fake() {
  const did: { what: string; with: any; key?: string }[] = [];
  const prices = new Map<string, any>();
  const subs = new Map<string, any>();
  const sessions = new Map<string, any>();
  const invoices = new Map<string, any>();
  const once = new Map<string, any>();
  const note = (what: string, w: any, o?: any) => void did.push({ what, with: w, key: o?.idempotencyKey });
  const keyed = (o: any, make: () => any) => {
    if (!o?.idempotencyKey) return make();
    if (!once.has(o.idempotencyKey)) once.set(o.idempotencyKey, make());
    return once.get(o.idempotencyKey);
  };
  let n = 0;
  let decline = false;
  const priceById = (id: string) => [...prices.values()].find((p) => p.id === id);
  const api = {
    customers: { create: async (p: any, o: any) => (note("customer", p, o), keyed(o, () => ({ id: `cus_${slug}` }))) },
    prices: {
      list: async (p: any) => ({ data: p.lookup_keys.flatMap((k: string) => prices.get(k) ?? []) }),
      create: async (p: any) => (note("price", p), prices.set(p.lookup_key, { id: `price_${p.metadata.plan}`, ...p }), prices.get(p.lookup_key)),
    },
    subscriptions: {
      list: async () => ({ data: [...subs.values()] }),
      retrieve: async (id: string) => structuredClone(subs.get(id)),
      update: async (id: string, p: any) => {
        note("move", p);
        const s = subs.get(id);
        if (p.discounts) {
          if (p.discounts[0].promotion_code === "promo_NEWONLY") throw new Stripe.errors.StripeInvalidRequestError({ message: "no", type: "invalid_request_error" } as never);
          s.discounts = [{ promotion_code: { code: "PILOT" }, source: { coupon: { percent_off: 100, amount_off: null } }, end: secs("2027-06-01T00:00:00Z") }];
          return s;
        }
        if (decline && p.proration_behavior === "always_invoice") return { ...s, pending_update: { expires_at: 1 }, latest_invoice: { hosted_invoice_url: "https://invoice.stripe.com/i/check" } };
        s.items.data[0].price = priceById(p.items[0].price);
        return s;
      },
    },
    checkout: { sessions: {
      list: async () => ({ data: [...sessions.values()].filter((s) => s.status === "open") }),
      create: async (p: any) => (note("checkout", p), sessions.set(`cs_${++n}`, { id: `cs_${n}`, status: "open", customer: p.customer, url: `https://checkout.stripe.com/cs_${n}` }), sessions.get(`cs_${n}`)),
      expire: async (id: string) => void (sessions.get(id).status = "expired"),
      retrieve: async (id: string) => sessions.get(id),
    } },
    invoices: {
      create: async (p: any, o: any) => (note("invoice", p, o), keyed(o, () => ({ id: "in_last" }))),
      retrieve: async (id: string) => invoices.get(id),
      createPreview: async (p: any) => (note("preview", p), { amount_due: 1234 }),
    },
    promotionCodes: { list: async (p: any) => ({ data: ["PILOT", "NEWONLY"].includes(p.code) ? [{ id: `promo_${p.code}`, code: p.code }] : [] }) },
    invoiceItems: { create: async (p: any, o: any) => keyed(o, () => (note("item", p, o), { id: `ii_${++n}` })) },
    billingPortal: { configurations: { list: async () => ({ data: [] }), create: async (p: any) => (note("portal", p), { id: "bpc_1" }) }, sessions: { create: async (p: any) => (note("manage", p), { url: "https://billing.stripe.com/p" }) } },
  };
  return {
    api: api as unknown as Stripe, did, sessions,
    last: (what: string) => did.filter((d) => d.what === what).at(-1)?.with,
    count: (what: string) => did.filter((d) => d.what === what).length,
    declines: (d: boolean) => void (decline = d),
    /** Someone pays on Stripe's page. */
    pays: (id: string, plan: PlanKey, more: object = {}) => void subs.set(id, { id, status: "active", customer: `cus_${slug}`, cancel_at: null, cancel_at_period_end: false, items: { data: [{ id: "si_1", current_period_end: 0, price: { id: `price_${plan}`, metadata: { plan } } }] }, ...more }),
    set: (id: string, more: object) => void Object.assign(subs.get(id), more),
    invoice: (id: string, status: string) => void invoices.set(id, { id, status }),
  };
}
let f = fake();
const event = (type: string, object: object) => hear({ id: "evt", type, data: { object } } as unknown as Stripe.Event);
/** The 1st comes round, and Stripe opens the month's bill. */
const renews = async (sub: string, invoice: string, status = "draft") => (f.invoice(invoice, status), event("invoice.created", { id: invoice, billing_reason: "subscription_cycle", parent: { subscription_details: { subscription: sub } } }));

before(async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-10T12:00:00Z") });
  const a = await prisma.agency.create({ data: { name: "Billing", slug, users: { create: { email: `${slug}@example.com`, passwordHash: "x", firstName: "Ada", lastName: "Min", role: "ADMIN" } } }, include: { users: true } });
  agencyId = a.id;
  by = a.users[0]!;
});
beforeEach(async () => {
  f = fake();
  useStripe(f.api);
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", CHARGE_AGENCIES: "2027-01-10" });
  await prisma.creditUse.deleteMany({ where: { agencyId } });
  await prisma.meterBill.deleteMany({ where: { agencyId } });
  await prisma.inboxItem.deleteMany({ where: { agencyId } });
  await prisma.agency.update({ where: { id: agencyId }, data: { plan: "solo", meterLimit: null, creditsTold: null, stripeCustomerId: null, stripeSubId: null, payState: null, voucher: Prisma.DbNull, payDue: null, payEnds: null, paidFrom: null, nextPlan: null, nextPlanFrom: null, creditsMonth: null, creditsGiven: null, freeUntil: null, createdAt: new Date("2027-01-10T12:00:00Z") } });
});
afterEach(() => {
  for (const k of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CHARGE_AGENCIES"]) delete process.env[k];
});
after(async () => {
  mock.timers.reset();
  useStripe(null);
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
});

/** Paying for a plan from the start of March. */
async function onPlan(plan: PlanKey, from = "2027-03-01T09:00:00Z") {
  now(from);
  assert.ok((await payFor(by, plan)).ok);
  f.pays("sub_1", plan);
  await sync("sub_1");
}

test("nobody is charged without a day, or without Stripe", () => {
  now("2027-06-01T12:00:00Z");
  process.env.CHARGE_AGENCIES = "1";
  assert.ok(freeForNow());
  process.env.CHARGE_AGENCIES = "2027-06-02";
  assert.ok(freeForNow());
  process.env.CHARGE_AGENCIES = "2027-06-01";
  assert.equal(freeForNow(), null);
  delete process.env.STRIPE_WEBHOOK_SECRET;
  assert.ok(freeForNow(), "with no way to pay, nothing stops");
});

test("an agency already here stays free, is told once, and has at least 30 days and until a 1st", async () => {
  await prisma.agency.update({ where: { id: agencyId }, data: { createdAt: new Date("2026-12-20T12:00:00Z") } });
  now("2027-01-09T12:00:00Z");
  assert.equal(await tellCharging(10_000), 0, "not before it's switched on");
  now("2027-01-30T12:00:00Z");
  assert.equal(standing(await agency()), "free", "until they've been told");
  await tellCharging(10_000);
  await tellCharging(10_000);
  const told = await inbox(/free for you until 1 April 2027/);
  assert.equal(told.length, 1, "1 March is only 30 days off, and they get a day more");
  assert.match(told[0]!.body!, /£49 a month/);
  await prisma.agency.update({ where: { id: agencyId }, data: { freeUntil: new Date("2027-03-01T00:00:00Z") } });
  const r = await payFor(by);
  assert.ok(r.ok && r.url);
  const c = f.last("checkout");
  assert.equal(c.subscription_data.trial_end, secs("2027-03-01T00:00:00Z"));
  assert.equal(c.subscription_data.billing_cycle_anchor_config, undefined);
  f.pays("sub_1", "solo", { status: "trialing", trial_end: secs("2027-03-01T00:00:00Z") });
  await sync("sub_1");
  assert.deepEqual([(await agency()).payState, (await nextBill(await agency()))!.total], ["active", 49]);
  // While it's free, any plan is still free to choose, up or down.
  assert.ok((await choosePlan(by, "mega")).ok);
  assert.equal((await agency()).plan, "mega");
  assert.equal(f.last("move").proration_behavior, "none");
  assert.equal((await creditsUsed(agencyId)).included, 10);
  // What was used while it was free is never billed.
  await use(200);
  now("2027-03-01T00:30:00Z");
  await renews("sub_1", "in_1");
  assert.equal(f.count("item"), 0);
  assert.equal((await creditsUsed(agencyId)).included, 60);
  now("2027-02-28T12:00:00Z");
  assert.equal((await startPaying(by, "solo")).ok, false, "too close to the day to set up");
});

test("an agency that joins once charging is on pays before it starts, and one that stops keeps what it has, and can't add to it", async () => {
  now("2027-03-05T12:00:00Z");
  assert.equal(standing(await agency()), "none");
  assert.match((await spent(agencyId))!, /isn't paying/);
  assert.match((await full(agencyId, "properties"))!, /isn't paying/);
  assert.equal((await saveProperty(by, home(1))).ok, false);
  assert.equal(await storageLimit(agencyId), 0);
  assert.equal((await inbox(/Swarmp has stopped/)).length, 0);
  await prisma.agency.update({ where: { id: agencyId }, data: { plan: "enterprise" } });
  assert.equal(await spent(agencyId), null, "one agreed by hand is billed by hand");
  assert.equal((await payFor(by)).ok, false);
});

test("starting part of the way through a month pays for the days left, with that share of the credits", async () => {
  now("2027-04-16T12:00:00Z");
  await use(2);
  const r = await payFor(by, "mega");
  assert.ok(r.ok && r.url);
  assert.equal((await agency()).plan, "solo", "not theirs until it's paid for");
  const c = f.last("checkout");
  assert.deepEqual(c.subscription_data.billing_cycle_anchor_config, { day_of_month: 1, hour: 0, minute: 0, second: 0 });
  assert.equal(f.last("price").unit_amount, 12_900);
  // A second tab: the first page can't be paid as well.
  await payFor(by, "mega");
  assert.deepEqual([...f.sessions.values()].map((s) => s.status), ["expired", "open"]);
  f.pays("sub_1", "mega");
  Object.assign(f.sessions.get("cs_2"), { subscription: "sub_1" });
  await backFromStripe(agencyId, "cs_2");
  await sync("sub_1");
  const used = await creditsUsed(agencyId);
  near(used.included, 2 + 30);
  assert.deepEqual([(await agency()).plan, used.standing, used.meterLimit], ["mega", "paid", 129]);
  // Paying again goes to the card and invoices, not to a second plan.
  assert.ok((await startPaying(by, "mega")).ok);
  assert.deepEqual([f.count("checkout"), f.count("manage")], [2, 1]);
});

test("someone else's payment page changes nothing here", async () => {
  await onPlan("solo");
  f.sessions.set("cs_x", { id: "cs_x", customer: "cus_other", subscription: "sub_other" });
  await backFromStripe(agencyId, "cs_x");
  assert.equal((await agency()).stripeSubId, "sub_1");
});

test("moving up is paid for at once, and doesn't happen when the payment doesn't", async () => {
  await onPlan("solo");
  now("2027-03-22T09:00:00Z");
  assert.ok((await payFor(by, "mega")).ok);
  const cost = (await costToMove(agencyId, "mega"))!;
  assert.equal(cost.pence, 1234);
  f.declines(true);
  const no = await choosePlan(by, "mega", cost.when);
  assert.ok(no.ok && no.url?.startsWith("https://invoice.stripe.com/"));
  assert.equal((await agency()).plan, "solo");
  f.declines(false);
  assert.ok((await choosePlan(by, "mega", cost.when)).ok);
  const m = f.last("move");
  assert.deepEqual([m.proration_behavior, m.payment_behavior, m.proration_date], ["always_invoice", "pending_if_incomplete", cost.when]);
  assert.equal((await agency()).plan, "mega");
  near((await creditsUsed(agencyId)).included, 10 + (50 * 10) / 31);
  await sync("sub_1");
  near((await creditsUsed(agencyId)).included, 10 + (50 * 10) / 31);
});

test("moving down waits for the 1st, and the month before is billed by the plan it was on, once", async () => {
  await onPlan("mega");
  await use(65.5);
  assert.ok((await choosePlan(by, "solo")).ok);
  let a = await agency();
  assert.deepEqual([a.plan, a.nextPlan, a.nextPlanFrom?.toISOString()], ["mega", "solo", "2027-04-01T00:00:00.000Z"]);
  assert.equal(f.last("move").proration_behavior, "none");
  near((await nextBill(a))!.total, 49 + 5.5);
  // Changed their mind, and back again.
  assert.ok((await choosePlan(by, "mega")).ok);
  assert.equal((await agency()).nextPlan, null);
  assert.ok((await choosePlan(by, "solo")).ok);
  now("2027-04-01T00:05:00Z");
  // Stripe's news can arrive in any order.
  await event("customer.subscription.updated", { id: "sub_1" });
  await renews("sub_1", "in_2");
  await renews("sub_1", "in_2");
  a = await agency();
  assert.deepEqual([a.plan, a.nextPlan], ["solo", null]);
  assert.equal(f.count("item"), 1);
  assert.deepEqual([f.last("item").amount, f.last("item").invoice], [550, "in_2"]);
  assert.match(f.last("item").description, /March 2027/);
  assert.equal((await creditsUsed(agencyId)).included, 10);
});

test("moving up from a smaller plan chosen for next month pays from the one they have", async () => {
  await onPlan("mega");
  await choosePlan(by, "solo");
  assert.ok((await movePlan(by, "ultra")).ok);
  const moves = f.did.filter((d) => d.what === "move").slice(-2).map((d) => [d.with.items[0].price, d.with.proration_behavior]);
  assert.deepEqual(moves, [["price_mega", "none"], ["price_ultra", "always_invoice"]]);
  assert.deepEqual([(await agency()).plan, (await agency()).nextPlan], ["ultra", null]);
});

test("a bill that closed before we heard goes on the next one", async () => {
  await onPlan("solo");
  await use(12);
  now("2027-04-01T03:00:00Z");
  await renews("sub_1", "in_2", "open");
  assert.deepEqual([f.last("item").invoice, f.last("item").subscription, f.last("item").amount], [undefined, "sub_1", 200]);
});

test("the limit is the most they pay, and can't be put below what's on the meter", async () => {
  await onPlan("solo");
  assert.ok((await setMeterLimit(by, "5")).ok);
  await use(18);
  assert.match((await spent(agencyId))!, /limit of £5/);
  assert.ok((await setMeterLimit(by, "20")).ok);
  const less = await setMeterLimit(by, "0");
  assert.ok(!less.ok && less.error.includes("£8"));
  assert.ok((await setMeterLimit(by, "8")).ok);
  await use(4);
  now("2027-04-01T00:01:00Z");
  // Lowered on the 1st, before the bill: last month keeps the limit it had.
  assert.ok((await setMeterLimit(by, "0")).ok);
  await renews("sub_1", "in_2");
  assert.equal(f.last("item").amount, 800);
});

test("after a failed payment the plan carries on for 14 days without a meter, then rests until it's paid", async () => {
  await onPlan("solo");
  now("2027-04-01T01:30:00Z");
  f.set("sub_1", { status: "past_due" });
  await event("invoice.payment_failed", { id: "in_2", parent: { subscription_details: { subscription: "sub_1" } } });
  await sync("sub_1");
  assert.equal((await inbox(/didn't go through/)).length, 1);
  assert.equal(standing(await agency()), "late");
  assert.equal(await spent(agencyId), null);
  await use(11);
  assert.match((await spent(agencyId))!, /used up/);
  assert.equal((await choosePlan(by, "mega")).ok, false);
  now("2027-04-16T01:30:00Z");
  assert.equal(standing(await agency()), "none");
  f.set("sub_1", { status: "active" });
  await sync("sub_1");
  assert.equal(standing(await agency()), "paid");
});

test("a cancelled plan runs to the end of the month, and its meter gets a last bill of its own", async () => {
  await onPlan("solo");
  await use(13);
  f.set("sub_1", { cancel_at: secs("2027-04-01T00:00:00Z") });
  await event("customer.subscription.updated", { id: "sub_1" });
  assert.equal(await nextBill(await agency()), null);
  assert.equal(standing(await agency()), "paid");
  assert.equal((await choosePlan(by, "mega")).ok, false);
  now("2027-04-01T00:01:00Z");
  f.set("sub_1", { status: "canceled" });
  await event("customer.subscription.deleted", { id: "sub_1" });
  await event("customer.subscription.deleted", { id: "sub_1" });
  assert.deepEqual([f.count("invoice"), f.count("item"), f.last("item").amount, f.last("item").invoice], [1, 1, 300, "in_last"]);
  assert.equal((await inbox(/plan has stopped/)).length, 1);
  assert.equal(standing(await agency()), "none");
  // Back later the same month, on a new one.
  now("2027-04-16T12:00:00Z");
  assert.ok((await payFor(by)).ok);
  f.pays("sub_2", "solo");
  await sync("sub_2");
  await event("customer.subscription.deleted", { id: "sub_1" });
  assert.deepEqual([(await agency()).stripeSubId, standing(await agency())], ["sub_2", "paid"]);
  await use(8);
  now("2027-05-01T00:01:00Z");
  await renews("sub_2", "in_5");
  assert.deepEqual([f.last("item").amount, f.last("item").invoice], [300, "in_5"]);
});

test("a voucher comes off the plan until it runs out, and never off the meter", async () => {
  assert.equal((await useVoucher(by, "PILOT")).ok, false, "typed on Stripe's page when they start");
  await onPlan("mega");
  assert.equal(f.last("checkout").allow_promotion_codes, true);
  assert.equal((await useVoucher(by, "NOPE")).ok, false);
  assert.equal((await useVoucher(by, "NEWONLY")).ok, false);
  assert.ok((await useVoucher(by, " PILOT ")).ok);
  assert.equal((await useVoucher(by, "PILOT")).ok, false, "one at a time");
  await use(64);
  const bill = (await nextBill(await agency()))!;
  assert.equal(bill.off, 129);
  near(bill.total, 4);
  now("2027-04-01T00:05:00Z");
  await renews("sub_1", "in_2");
  assert.deepEqual([f.last("item").amount, f.last("item").discountable], [400, false]);
  now("2027-05-20T12:00:00Z");
  assert.equal((await nextBill(await agency()))!.total, 129, "it has run out by the 1st of June");
  f.set("sub_1", { discounts: [] });
  await sync("sub_1");
  assert.equal((await agency()).voucher, null);
});

test("plans aren't changed on Stripe's own pages", async () => {
  await onPlan("solo");
  assert.ok((await manage(by)).ok);
  assert.equal(f.last("portal").features.subscription_update, undefined);
  assert.equal(PLANS.solo.price, 49);
});

test("only Stripe can say something happened", async () => {
  await onPlan("solo");
  useStripe(Object.assign(f.api, { webhooks: new Stripe("sk_test_x").webhooks }));
  mock.timers.reset();
  const body = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } });
  const post = (signature: string) => POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST", body, headers: { "stripe-signature": signature } }));
  const signed = (secret: string) => new Stripe("sk_test_x").webhooks.generateTestHeaderString({ payload: body, secret });
  assert.equal((await post("t=1,v1=nope")).status, 401);
  assert.equal((await post(signed("whsec_other"))).status, 401);
  assert.equal((await post(signed("whsec_x"))).status, 200);
  mock.timers.enable({ apis: ["Date"] });
  delete process.env.STRIPE_SECRET_KEY;
  assert.equal((await post(signed("whsec_x"))).status, 404);
});
