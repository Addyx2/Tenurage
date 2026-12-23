import { Prisma, type Agency } from "@prisma/client";
import Stripe from "stripe";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { wrong, type Actor } from "@/lib/swarmp/action";
import { sendToInbox } from "@/lib/teamline/inbox";
import { londonDay, londonTime } from "@/lib/time";

import { chargeDate, chargeFrom, freeForNow, isChoice, planOf, PLANS, stripeReady, type Plan, type PlanKey } from "./plans";
import { creditsIn, creditsUsed, GRACE_DAYS, meteredIn, monthOf, monthStart, prepaid } from "./usage";

// Paying for a plan. Stripe takes the money, keeps the card, tries failed
// payments again and makes the invoices; Tenurage never sees a card number.
//
// Everyone's month starts on the 1st, the same day credits do. An agency that
// starts part of the way through one pays for the days left. Moving up is paid
// for at once. Moving down happens on the 1st, so the month already paid for is
// kept. What the meter came to goes on the next month's bill, as one line.
//
// Stripe is the only record of who has paid. sync() reads it and brings the
// agency into line; every webhook and every change made here ends there, and it
// can run any number of times, in any order.

let client: Stripe | null = null;
export const stripe = (): Stripe => (client ??= new Stripe(process.env.STRIPE_SECRET_KEY!, { maxNetworkRetries: 2, timeout: 15_000 }));
/** For tests. */
export const useStripe = (s: Stripe | null) => void (client = s);

const LIVE = ["active", "trialing", "past_due"];
const DAY = 86_400_000;
const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const BILLING = "/accounts/billing";
const at = (seconds: number) => new Date(seconds * 1000);
/** The next 1st, when Stripe's month and ours both start. */
export const nextFirst = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
export const paying = (a: Pick<Agency, "payState">) => a.payState === "active" || a.payState === "past_due";
export type Go = { ok: true; url: string } | { ok: false; error: string };

/** The price of a plan in Stripe, made the first time it's needed. A new price in plans.ts makes a new one here, and agencies already paying stay on the old one until they're moved. */
async function priceFor(plan: Plan): Promise<string> {
  const key = `cornerstone_${plan.key}_${plan.price! * 100}`;
  const found = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const made = await stripe().prices.create({ currency: "gbp", unit_amount: plan.price! * 100, recurring: { interval: "month" }, lookup_key: key, metadata: { plan: plan.key }, product_data: { name: plan.name, metadata: { plan: plan.key } } }, { idempotencyKey: `price:${key}` });
  return made.id;
}

async function customerFor(by: Actor): Promise<string> {
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } });
  if (a.stripeCustomerId) return a.stripeCustomerId;
  const made = await stripe().customers.create({ name: a.name, email: a.email ?? by.email, metadata: { agencyId: a.id } }, { idempotencyKey: `customer:${a.id}` });
  await prisma.agency.update({ where: { id: a.id }, data: { stripeCustomerId: made.id } });
  return made.id;
}

/** When an agency setting up payment today is first charged: null for now, or the day its free time ends. Stripe wants two days' warning of a date, so in the last two there's nothing to set up until it comes. */
function firstCharge(a: Agency): { from: Date | null } | null {
  // What was paid by PayPal runs out first. The plan carries on for a while after that, so there's no gap.
  if (prepaid(a)) return null;
  if (!freeForNow(a)) return { from: null };
  return a.freeUntil && a.freeUntil.getTime() - Date.now() > 2 * DAY + 3_600_000 ? { from: a.freeUntil } : null;
}
/** Whether an admin can set up paying today. */
export const canPay = (a: Agency) => stripeReady() && firstCharge(a) !== null;

/** Stripe's page for starting to pay for a plan. Callers check that an admin asked and that what they have fits. */
export async function startPaying(by: Actor, key: PlanKey): Promise<Go> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const first = stripeReady() ? firstCharge(await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } })) : null;
  if (!first || !isChoice(key)) return wrong("Paying for a plan isn't open yet.");
  const customer = await customerFor(by);
  // One that's stuck unpaid is put right with a new card, not paid for a second time.
  const subs = await stripe().subscriptions.list({ customer, status: "all", limit: 20 });
  if (subs.data.some((s) => [...LIVE, "unpaid", "paused"].includes(s.status))) return manage(by);
  // A page left open in another tab could be paid as well as this one.
  const open = await stripe().checkout.sessions.list({ customer, status: "open", limit: 20 });
  for (const s of open.data) await stripe().checkout.sessions.expire(s.id).catch(() => null);
  const plan = PLANS[key];
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: by.agencyId,
    line_items: [{ price: await priceFor(plan), quantity: 1 }],
    // Cards, Apple Pay and Google Pay. Moving up a plan needs a payment that clears at once, which Direct Debit doesn't.
    allowed_payment_method_types: ["card"],
    locale: "en-GB",
    // Vouchers: made in Stripe, as promotion codes.
    allow_promotion_codes: true,
    subscription_data: { metadata: { agencyId: by.agencyId }, ...(first.from ? { trial_end: first.from.getTime() / 1000 } : { billing_cycle_anchor_config: { day_of_month: 1, hour: 0, minute: 0, second: 0 }, proration_behavior: "create_prorations" as const }) },
    custom_text: { submit: { message: `You'll pay £${plan.price} on the 1st of each month until you cancel. If Swarmp goes past the plan's credits, what it does is added to your next bill, up to the monthly limit you set in Billing.` } },
    success_url: `${appUrl()}${BILLING}/done?session={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl()}${BILLING}#plans`,
  });
  return session.url ? { ok: true, url: session.url } : wrong("Stripe didn't open just now. Try again.");
}

const PORTAL = "1";
/** Stripe's pages for the card, invoices and cancelling. Plans aren't changed there, because it can't tell whether everything fits. */
export async function manage(by: Actor): Promise<Go> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } });
  if (!stripeReady() || !a.stripeCustomerId) return wrong("There's nothing to manage until you pay for a plan.");
  const known = await stripe().billingPortal.configurations.list({ active: true, limit: 100 });
  const configuration =
    known.data.find((c) => c.metadata?.tenurage === PORTAL)?.id ??
    (await stripe().billingPortal.configurations.create({
      metadata: { tenurage: PORTAL },
      features: { customer_update: { enabled: true, allowed_updates: ["name", "email", "address"] }, invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: "at_period_end" } },
    })).id;
  const s = await stripe().billingPortal.sessions.create({ customer: a.stripeCustomerId, configuration, return_url: `${appUrl()}${BILLING}/done` });
  return { ok: true, url: s.url };
}

const planIn = (s: Stripe.Subscription): Plan | null => {
  const key = s.items.data[0]?.price.metadata?.plan;
  return isChoice(key) ? PLANS[key] : null;
};
/** What a voucher takes off the plan. It never covers the meter, which costs us money. */
export interface Voucher {
  code: string | null;
  /** One or the other. */
  percent: number | null;
  pence: number | null;
  /** When it runs out, or null when it doesn't. */
  ends: string | null;
}
export const voucherOf = (a: Pick<Agency, "voucher">) => a.voucher as Voucher | null;
/** Pounds of a price left to pay after a voucher. */
export const lessVoucher = (pounds: number, v: Voucher | null) => (v ? Math.max(0, Math.round(pounds * 100 * (1 - (v.percent ?? 0) / 100)) - (v.pence ?? 0)) / 100 : pounds);
const VOUCHER = ["discounts", "discounts.promotion_code", "discounts.source.coupon"];
function voucherIn(s: Stripe.Subscription): Voucher | null {
  const d = s.discounts?.[0];
  if (!d || typeof d === "string") return null;
  const c = d.source.coupon;
  if (!c || typeof c === "string") return null;
  return { code: d.promotion_code && typeof d.promotion_code !== "string" ? d.promotion_code.code : null, percent: c.percent_off, pence: c.amount_off, ends: d.end ? at(d.end).toISOString() : null };
}

/** Puts a voucher on a plan that's already being paid for. Someone starting to pay types it on Stripe's page instead. */
export async function useVoucher(by: Actor, typed: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const code = typed.trim();
  if (!/^[\w-]{1,60}$/.test(code)) return wrong("Type the voucher as it's written, with no spaces.");
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } });
  if (!stripeReady() || !a.stripeSubId || !paying(a)) return wrong("Vouchers are typed on the payment page, when you pay for a plan.");
  if (a.voucher) return wrong("Your plan already has a voucher. You can use another once it runs out.");
  const [found] = (await stripe().promotionCodes.list({ code, active: true, limit: 1 })).data;
  if (!found) return wrong("That voucher isn't one of ours, or it has run out.");
  try {
    await stripe().subscriptions.update(a.stripeSubId, { discounts: [{ promotion_code: found.id }] });
  } catch (error) {
    // It's for someone else, or for new agencies only.
    if (error instanceof Stripe.errors.StripeInvalidRequestError) return wrong("That voucher can't be used on your plan.");
    throw error;
  }
  await sync(a.stripeSubId);
  await recordAudit(by, { action: "plan.voucher", summary: `Used the voucher ${found.code}`, targetType: "agency", targetId: by.agencyId });
  return { ok: true };
}

/** What a card would be charged now to move up, in pence, and the moment that's worked out for. Null when it's nothing. */
export async function costToMove(agencyId: string, key: PlanKey): Promise<{ pence: number; when: number } | null> {
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: agencyId } });
  if (!a.stripeSubId || !a.stripeCustomerId || !paying(a) || freeForNow(a) || planOf(a.plan).price! >= PLANS[key].price!) return null;
  const s = await stripe().subscriptions.retrieve(a.stripeSubId);
  const when = Math.floor(Date.now() / 1000);
  // A smaller plan chosen for next month is undone first, so this is from the one they have.
  const [now, next] = [await priceFor(planOf(a.plan)), await priceFor(PLANS[key])];
  if (s.items.data[0]!.price.id !== now) return { pence: Math.round((lessVoucher(PLANS[key].price!, voucherOf(a)) - lessVoucher(planOf(a.plan).price!, voucherOf(a))) * 100 * shareLeft()), when };
  const p = await stripe().invoices.createPreview({ customer: a.stripeCustomerId, subscription: s.id, subscription_details: { items: [{ id: s.items.data[0]!.id, price: next }], proration_behavior: "always_invoice", proration_date: when } });
  return { pence: p.amount_due, when };
}

/** Moves an agency that's paying to another plan. Returns a page to go to when its bank wants to check the payment. Callers check that an admin asked and that what they have fits. */
export async function movePlan(by: Actor, key: PlanKey, when?: number): Promise<{ ok: true; url?: string } | { ok: false; error: string }> {
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } });
  if (!a.stripeSubId) return wrong("Your agency isn't paying for a plan yet.");
  if (a.payState === "past_due") return wrong("Your last payment didn't go through. Put that right first, under Card and invoices.");
  if (a.payEnds) return wrong("Your plan is set to stop. Choose to keep it first, under Card and invoices.");
  const s = await stripe().subscriptions.retrieve(a.stripeSubId);
  const item = s.items.data[0]!.id;
  const [had, wants] = [planOf(a.plan), PLANS[key]];
  const up = wants.price! > had.price!;
  if (freeForNow(a) || !up) {
    await stripe().subscriptions.update(s.id, { items: [{ id: item, price: await priceFor(wants) }], proration_behavior: "none" });
  } else {
    // From the plan they have and have paid for, not the smaller one they'd chosen for next month.
    if (planIn(s)?.key !== had.key) await stripe().subscriptions.update(s.id, { items: [{ id: item, price: await priceFor(had) }], proration_behavior: "none" });
    const soon = when && Math.abs(Date.now() / 1000 - when) < 3600 ? when : undefined;
    const r = await stripe().subscriptions.update(s.id, { items: [{ id: item, price: await priceFor(wants) }], proration_behavior: "always_invoice", payment_behavior: "pending_if_incomplete", ...(soon ? { proration_date: soon } : {}), expand: ["latest_invoice"] });
    if (r.pending_update) {
      await sync(s.id);
      const invoice = r.latest_invoice as Stripe.Invoice | null;
      return invoice?.hosted_invoice_url ? { ok: true, url: invoice.hosted_invoice_url } : wrong("The payment didn't go through, so you're still on the plan you had. Check your card under Card and invoices.");
    }
  }
  await sync(s.id);
  return { ok: true };
}

/** How much of this month is left, counting today. */
export function shareLeft(day = londonDay()): number {
  const [y, m, d] = day.split("-").map(Number);
  const days = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return (days - d! + 1) / days;
}

/** Works out what a month's meter came to, once, before anything about the plan changes. */
async function close(tx: Prisma.TransactionClient, a: Agency, month: string) {
  if (await tx.meterBill.findUnique({ where: { agencyId_month: { agencyId: a.id, month } } })) return;
  const pence = Math.round((await meteredIn(tx, a.id, a, month)) * 100);
  // A month that isn't over can still come to something, if they start paying again in it.
  if (pence || month !== monthOf()) await tx.meterBill.create({ data: { agencyId: a.id, month, pence } });
}
const lastMonth = () => monthOf(new Date(monthStart().getTime() - DAY));

/** Holds the agency's row, so two webhooks can't work on it at once, and closes last month first. */
export async function holding<T>(agencyId: string, work: (tx: Prisma.TransactionClient, a: Agency) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Agency" WHERE "id" = ${agencyId} FOR UPDATE`;
    const a = await tx.agency.findUniqueOrThrow({ where: { id: agencyId } });
    if (paying(a) && !freeForNow(a)) await close(tx, a, lastMonth());
    return work(tx, a);
  }, { timeout: 40_000, maxWait: 20_000 });
}

type Told = "failed" | "ended";
/** Reads a subscription from Stripe and brings its agency into line with it. */
export async function sync(subId: string): Promise<void> {
  const first = await stripe().subscriptions.retrieve(subId);
  const customer = typeof first.customer === "string" ? first.customer : first.customer.id;
  const agency = await prisma.agency.findUnique({ where: { stripeCustomerId: customer }, select: { id: true } });
  if (!agency) return;
  const told = await holding(agency.id, async (tx, a): Promise<Told | null> => {
    // Read again now nothing else is changing it: what was read above may be older than what's saved.
    const s = await stripe().subscriptions.retrieve(subId, { expand: VOUCHER });
    const live = LIVE.includes(s.status);
    if (a.stripeSubId && a.stripeSubId !== s.id && (paying(a) || !live)) {
      if (live) console.error(JSON.stringify({ event: "second_subscription", agencyId: a.id, had: a.stripeSubId, also: s.id }));
      return null;
    }
    const was = paying(a);
    if (!live) {
      if (was && !freeForNow(a)) await close(tx, a, monthOf());
      // Never started: they left before the first payment.
      if (!was && a.payState !== "ended") return null;
      await tx.agency.update({ where: { id: a.id }, data: { payState: "ended", voucher: Prisma.DbNull, payDue: null, payEnds: null, nextPlan: null, nextPlanFrom: null } });
      return was ? "ended" : null;
    }
    const plan = planIn(s);
    if (!plan) throw new Error(`Subscription ${s.id} isn't for one of the plans`);
    const month = monthOf();
    const free = freeForNow(a) !== null;
    const had = planOf(a.plan);
    const data: Prisma.AgencyUpdateInput = { stripeSubId: s.id };
    const used = async () => (await creditsIn(tx, a.id, month)) * 100;
    if (!was) {
      // Whatever was used before paying isn't billed: the credits paid for start from there.
      Object.assign(data, { plan: plan.key, paidFrom: s.status === "trialing" && s.trial_end ? at(s.trial_end) : new Date(), nextPlan: null, nextPlanFrom: null, creditsTold: null });
      Object.assign(data, free ? { creditsMonth: null, creditsGiven: null } : { creditsMonth: month, creditsGiven: Math.ceil((await used()) + plan.credits * 100 * shareLeft()) });
    } else if (free || plan.price! > had.price!) {
      Object.assign(data, { plan: plan.key, nextPlan: null, nextPlanFrom: null });
      if (!free) {
        const before = a.creditsMonth === month && a.creditsGiven !== null ? a.creditsGiven : had.credits * 100;
        Object.assign(data, { creditsMonth: month, creditsGiven: Math.ceil(before + (plan.credits - had.credits) * 100 * shareLeft()), creditsTold: null });
      }
    } else if (plan.key === had.key) {
      Object.assign(data, { nextPlan: null, nextPlanFrom: null });
    } else if (a.nextPlan && a.nextPlanFrom && a.nextPlanFrom <= new Date()) {
      Object.assign(data, { plan: plan.key, nextPlan: null, nextPlanFrom: null, creditsMonth: null, creditsGiven: null });
    } else {
      Object.assign(data, { nextPlan: plan.key, nextPlanFrom: a.nextPlanFrom ?? nextFirst() });
    }
    const failed = s.status === "past_due";
    const ends = s.cancel_at ?? (s.cancel_at_period_end ? s.items.data[0]!.current_period_end : null);
    Object.assign(data, { payState: failed ? "past_due" : "active", payDue: failed ? (a.payDue ?? new Date()) : null, payEnds: ends ? at(ends) : null, voucher: (voucherIn(s) as Prisma.InputJsonObject | null) ?? Prisma.DbNull });
    await tx.agency.update({ where: { id: a.id }, data });
    return failed && a.payState !== "past_due" ? "failed" : null;
  });
  if (told) await tell(agency.id, told);
}

export const adminsOf = (agencyId: string) => prisma.user.findMany({ where: { agencyId, role: "ADMIN", deactivatedAt: null }, select: { id: true } });
async function tell(agencyId: string, what: Told) {
  const [title, body] =
    what === "failed"
      ? ["Your payment for Tenurage didn't go through", `Check your card in Accounts, Billing. We'll try again. Your plan carries on for ${GRACE_DAYS} days, but Swarmp stops when this month's credits run out.`]
      : ["Your Tenurage plan has stopped", "Everything is still here to read and download. Swarmp is resting, and nothing new can be added until an admin chooses a plan in Accounts, Billing."];
  for (const u of await adminsOf(agencyId)) await sendToInbox(agencyId, { from: "swarmp", kind: "task", title, body, href: BILLING, urgent: true, userId: u.id, key: `paying:${u.id}` });
}

export const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-01T00:00:00Z`));

/** Puts what the meter came to on a bill: the month's own when it's still open, or one of its own when the plan has ended. */
async function billMeter(agencyId: string, draft: string | null): Promise<void> {
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: agencyId } });
  const due = await prisma.meterBill.findMany({ where: { agencyId, billedAt: null, pence: { gt: 0 } }, orderBy: { month: "asc" } });
  if (!due.length || !a.stripeCustomerId) return;
  let invoice = draft;
  if (!invoice && !paying(a)) invoice = (await stripe().invoices.create({ customer: a.stripeCustomerId, currency: "gbp", collection_method: "charge_automatically", auto_advance: true, pending_invoice_items_behavior: "exclude", metadata: { agencyId } }, { idempotencyKey: `last-bill:${agencyId}:${due.map((d) => d.month).join(",")}` })).id;
  for (const d of due) {
    // The key stops it going on twice when Stripe sends the same webhook again.
    const item = await stripe().invoiceItems.create({ customer: a.stripeCustomerId, currency: "gbp", amount: d.pence, description: `Swarmp past your plan's credits, ${monthName(d.month)}`, discountable: false, ...(invoice ? { invoice } : { subscription: a.stripeSubId! }), metadata: { agencyId, month: d.month } }, { idempotencyKey: `meter:${agencyId}:${d.month}` });
    await prisma.meterBill.update({ where: { agencyId_month: { agencyId, month: d.month } }, data: { itemId: item.id, billedAt: new Date() } });
  }
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));

/** Something happened in Stripe. It throws when it can't be dealt with, so Stripe sends it again later. */
export async function hear(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.pending_update_applied": {
      const s = event.data.object;
      await sync(s.id);
      if (event.type !== "customer.subscription.deleted") return;
      const a = await prisma.agency.findFirst({ where: { stripeSubId: s.id }, select: { id: true } });
      if (a) await billMeter(a.id, null);
      return;
    }
    case "invoice.created":
    case "invoice.paid":
    case "invoice.payment_failed": {
      const i = event.data.object;
      const sub = idOf(i.parent?.subscription_details?.subscription);
      if (!sub) return;
      await sync(sub);
      if (event.type !== "invoice.created" || i.billing_reason !== "subscription_cycle") return;
      const a = await prisma.agency.findFirst({ where: { stripeSubId: sub }, select: { id: true } });
      if (!a) return;
      // Stripe leaves it open for about an hour. If that's gone, this goes on the next one.
      const now = await stripe().invoices.retrieve(i.id!);
      await billMeter(a.id, now.status === "draft" ? i.id! : null);
      return;
    }
    case "checkout.session.completed": {
      const sub = idOf(event.data.object.subscription);
      if (sub) await sync(sub);
    }
  }
}

/** Catches up straight away when someone comes back from Stripe, instead of waiting for its webhook. */
export async function backFromStripe(agencyId: string, sessionId: string | null): Promise<void> {
  const a = await prisma.agency.findUniqueOrThrow({ where: { id: agencyId } });
  if (!stripeReady() || !a.stripeCustomerId) return;
  const session = sessionId ? await stripe().checkout.sessions.retrieve(sessionId) : null;
  if (session && idOf(session.customer) !== a.stripeCustomerId) return;
  const sub = idOf(session?.subscription) ?? a.stripeSubId;
  if (sub) await sync(sub);
}

/** The next bill as it stands, in pounds. Null when there won't be one. */
export async function nextBill(a: Agency): Promise<{ day: Date; plan: Plan; meter: number; off: number; total: number } | null> {
  if (!paying(a) || a.payEnds) return null;
  const plan = planOf(a.nextPlan ?? a.plan);
  const free = freeForNow(a) !== null;
  const meter = free ? 0 : (await creditsUsed(a.id)).metered;
  const day = free ? (a.freeUntil ?? nextFirst()) : nextFirst();
  const v = voucherOf(a);
  const price = lessVoucher(plan.price!, v?.ends && new Date(v.ends) <= day ? null : v);
  return { day, plan, meter, off: plan.price! - price, total: price + meter };
}

/** Once charging is switched on, tells the admins of every agency that was already here, once, and says when it's their turn: the 1st of a month at least 30 days off. Runs with the daily job. */
export async function tellCharging(most = 100): Promise<number> {
  const day = chargeFrom();
  if (!day || londonDay() < day) return 0;
  const some = await prisma.agency.findMany({ where: { plan: { not: "enterprise" }, demoForId: null, freeUntil: null, createdAt: { lt: londonTime(day)! } }, select: { id: true, plan: true }, take: most });
  const soonest = new Date(Date.now() + 31 * DAY);
  const until = nextFirst(soonest);
  for (const a of some) {
    const plan = planOf(a.plan);
    const claimed = await prisma.agency.updateMany({ where: { id: a.id, freeUntil: null }, data: { freeUntil: until } });
    if (!claimed.count) continue;
    const starts = chargeDate(until.toISOString().slice(0, 10));
    for (const u of await adminsOf(a.id)) await sendToInbox(a.id, { from: "swarmp", kind: "task", title: `Tenurage is free for you until ${starts}`, body: `After that, you're on ${plan.name}, which is £${plan.price} a month. You won't be charged unless you set up payment in Accounts, Billing. If you have a voucher, you can use it there. If you don't set it up, everything you have stays here to read and download, but Swarmp stops and nothing new can be added.`, href: BILLING, userId: u.id, key: `charging:${u.id}` });
  }
  return some.length;
}
