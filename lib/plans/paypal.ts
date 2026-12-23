import type { Agency, PlanPayment, Prisma, User } from "@prisma/client";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { wrong, type Actor } from "@/lib/swarmp/action";
import { sendToInbox } from "@/lib/teamline/inbox";
import { londonDay } from "@/lib/time";

import { adminsOf, holding, lessVoucher, monthName, nextFirst, shareLeft, voucherOf, type Voucher } from "./billing";
import { chargeDate, freeForNow, payPalEmail, planOf, PLANS, type Plan, type PlanKey } from "./plans";
import { creditsIn, GRACE_DAYS, monthOf, monthStart, prepaid, standing } from "./usage";

// Paying by PayPal, by hand, until Stripe is set up. An agency sends the money
// to PAYPAL_EMAIL and says so; someone in PAYMENTS_TEAM finds it in PayPal and
// confirms it, and only that starts the plan. PayPal tells Tenurage nothing.
//
// Months are paid for in advance, one at a time, and paidUntil is the 1st they
// run out on. Nothing can be taken by itself, so there's no meter: Swarmp stops
// when the plan's credits run out.

const DAY = 86_400_000;
/** How long before the 1st the next month can be paid for. */
const EARLY = 7 * DAY;
const BILLING = "/accounts/billing";
const RECEIVED = "/accounts/received";
type Result = { ok: true } | { ok: false; error: string };

const team = () => (process.env.PAYMENTS_TEAM ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
/** Whether someone can confirm payments: they run Tenurage, and their address is in PAYMENTS_TEAM. */
export const confirmsPayments = (u: Pick<User, "email">) => team().includes(u.email.toLowerCase());

/** What an agency puts on its payment, so it can be told from the others. */
export const referenceOf = (agencyId: string) => `TEN-${agencyId.slice(-6).toUpperCase()}`;
/** A month that's been said to be paid for, and is still to be found in PayPal. */
export const waitingFor = (agencyId: string) => prisma.planPayment.findFirst({ where: { agencyId, confirmedAt: null } });

export interface Owing {
  plan: Plan;
  /** start: from now to the end of the month. more: the difference, to move up. next: the month after. */
  kind: "start" | "more" | "next";
  month: string;
  pence: number;
  /** How much of the month it's for. */
  share: number;
  /** What it pays up to. */
  until: Date;
}

/** What an agency would pay today for a plan, or null when there's nothing to pay yet. */
export function owing(a: Agency, key: PlanKey): Owing | null {
  const plan = planOf(key);
  if (a.demoForId || plan.price === null || planOf(a.plan).price === null) return null;
  const [now, first] = [new Date(), nextFirst()];
  const soon = first.getTime() - now.getTime() <= EARLY;
  const less = (p: Plan, from: Date) => {
    const v = voucherOf(a);
    return lessVoucher(p.price!, v?.ends && new Date(v.ends) <= from ? null : v) * 100;
  };
  const after = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const next = (): Owing => ({ plan, kind: "next", month: first.toISOString().slice(0, 7), pence: Math.round(less(plan, first)), share: 1, until: after });
  if (freeForNow(a)) return soon && a.freeUntil?.getTime() === first.getTime() && !prepaid(a) ? next() : null;
  if (prepaid(a)) {
    const had = planOf(a.plan);
    const share = shareLeft();
    // Next month too, when that's already paid for.
    if (plan.price > had.price!) return { plan, kind: "more", month: monthOf(), pence: Math.round((less(plan, now) - less(had, now)) * share + (a.paidUntil! > first ? less(plan, first) - less(had, first) : 0)), share, until: a.paidUntil! };
    // A smaller plan waits for the 1st, and is paid for then.
    return soon && plan.key === had.key && !a.nextPlan && a.paidUntil! <= first ? next() : null;
  }
  // Paying late is for the whole month, because the plan never stopped.
  const share = standing(a) === "late" ? 1 : shareLeft();
  return { plan, kind: "start", month: monthOf(), pence: Math.round(less(plan, now) * share), share, until: first };
}

/** VOUCHERS="PILOT:100:3, FRIEND:50:12": the code, the percentage off, and for how many months. */
function voucherFor(typed: string): { code: string; percent: number; months: number } | null {
  for (const one of (process.env.VOUCHERS ?? "").split(",")) {
    const m = /^([\w-]{1,60}):(\d{1,3}):(\d{1,2})$/.exec(one.trim());
    if (m && m[1]!.toUpperCase() === typed.toUpperCase() && +m[2]! >= 1 && +m[2]! <= 100 && +m[3]! >= 1) return { code: m[1]!.toUpperCase(), percent: +m[2]!, months: +m[3]! };
  }
  return null;
}

/** Puts a voucher on an agency's plan, from the next month it pays for. */
export async function usePayPalVoucher(by: Actor, typed: string): Promise<Result> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const v = voucherFor(typed.trim());
  if (!payPalEmail() || !v) return wrong("That voucher isn't one of ours, or it has run out.");
  const r = await holding(by.agencyId, async (tx, a): Promise<Result> => {
    const from = prepaid(a) ? a.paidUntil! : freeForNow(a) ? a.freeUntil : monthStart();
    if (!from) return wrong("You can use a voucher once charging starts.");
    const had = voucherOf(a);
    if (had && (!had.ends || new Date(had.ends) > from)) return wrong("Your plan already has a voucher. You can use another once it runs out.");
    if (await tx.planPayment.count({ where: { agencyId: a.id, OR: [{ confirmedAt: null }, { voucher: v.code }] } })) return wrong("You've used that voucher already, or a payment is still being checked.");
    const ends = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + v.months, 1));
    const voucher: Voucher = { code: v.code, percent: v.percent, pence: null, ends: ends.toISOString() };
    await tx.agency.update({ where: { id: a.id }, data: { voucher: voucher as unknown as Prisma.InputJsonObject } });
    return { ok: true };
  });
  if (r.ok) await recordAudit(by, { action: "plan.voucher", summary: `Used the voucher ${v.code}`, targetType: "agency", targetId: by.agencyId });
  return r;
}

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;

/** An admin says they've sent the money, or starts a month their voucher covers. `seen` is the amount they were shown. Callers check that what they have fits. */
export async function saidPaid(by: Actor, key: PlanKey, seen: number): Promise<{ ok: true; started: boolean } | { ok: false; error: string }> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  if (!payPalEmail()) return wrong("Paying by PayPal isn't open.");
  const r = await holding(by.agencyId, async (tx, a): Promise<{ ok: true; p: PlanPayment; name: string } | { ok: false; error: string }> => {
    if (await tx.planPayment.count({ where: { agencyId: a.id, confirmedAt: null } })) return wrong("We're still checking your last payment.");
    const o = owing(a, key);
    if (!o) return wrong("There's nothing to pay for that plan just now.");
    if (o.pence !== seen) return wrong(`The amount has changed to ${pounds(o.pence)}. If you've sent the old one, get in touch and we'll put it right.`);
    const v = voucherOf(a);
    const p = await tx.planPayment.create({ data: { agencyId: a.id, plan: key, kind: o.kind, month: o.month, pence: o.pence, share: o.share, until: o.until, voucher: v && (!v.ends || new Date(v.ends) > new Date(`${o.month}-01T00:00:00Z`)) ? v.code : null } });
    return { ok: true, p, name: a.name };
  });
  if (!r.ok) return r;
  await recordAudit(by, { action: "plan.paid", summary: r.p.pence ? `Said ${pounds(r.p.pence)} was sent by PayPal for ${PLANS[key].name}` : `Started ${PLANS[key].name} with a voucher`, targetType: "agency", targetId: by.agencyId });
  if (!r.p.pence) return { ok: true, started: await confirmPayment(r.p.id, null) };
  const people = await prisma.user.findMany({ where: { email: { in: team(), mode: "insensitive" }, deactivatedAt: null }, select: { id: true, agencyId: true } });
  if (!people.length) console.error(JSON.stringify({ event: "nobody_confirms_payments", agencyId: by.agencyId, payment: r.p.id }));
  for (const u of people) await sendToInbox(u.agencyId, { from: "office", kind: "task", title: `Check PayPal for ${pounds(r.p.pence)} from ${r.name}`, body: `Their reference is ${referenceOf(by.agencyId)}. ${PLANS[key].name} starts for them when you confirm it.`, href: RECEIVED, urgent: true, userId: u.id, key: `paypal:${r.p.id}:${u.id}` });
  return { ok: true, started: false };
}

const tellAdmins = async (agencyId: string, title: string, body: string, key: string, urgent = false) => {
  for (const u of await adminsOf(agencyId)) await sendToInbox(agencyId, { from: "swarmp", kind: "task", title, body, href: BILLING, urgent, userId: u.id, key: `${key}:${u.id}` });
};

/** The money is there, so the plan starts, moves up or carries on. Doing it twice does nothing. Callers check who's asking. */
export async function confirmPayment(id: string, byId: string | null): Promise<boolean> {
  const p = await prisma.planPayment.findUnique({ where: { id } });
  if (!p) return false;
  const done = await holding(p.agencyId, async (tx, a) => {
    const claimed = await tx.planPayment.updateMany({ where: { id, confirmedAt: null }, data: { confirmedAt: new Date(), confirmedById: byId } });
    if (!claimed.count) return false;
    const [plan, had] = [planOf(p.plan), planOf(a.plan)];
    const data: Prisma.AgencyUpdateInput = { plan: plan.key, paidUntil: a.paidUntil && a.paidUntil > p.until ? a.paidUntil : p.until, paidFrom: a.paidFrom ?? new Date(), nextPlan: null, nextPlanFrom: null };
    if (p.kind === "start") {
      // Whatever was used before paying isn't taken off: the credits paid for start from there.
      const part = p.share < 1;
      Object.assign(data, { creditsMonth: part ? p.month : null, creditsGiven: part ? Math.ceil((await creditsIn(tx, a.id, p.month)) * 100 + plan.credits * 100 * p.share) : null, creditsTold: null });
    } else if (p.kind === "more" && p.month === monthOf()) {
      const before = a.creditsMonth === p.month && a.creditsGiven !== null ? a.creditsGiven : had.credits * 100;
      Object.assign(data, { creditsMonth: p.month, creditsGiven: Math.ceil(before + (plan.credits - had.credits) * 100 * p.share), creditsTold: null });
    }
    await tx.agency.update({ where: { id: a.id }, data });
    return true;
  });
  if (done && p.pence) await tellAdmins(p.agencyId, "Your payment has arrived", `Thank you. ${planOf(p.plan).name} is paid for until ${chargeDate(p.until.toISOString().slice(0, 10))}.`, `paypal-in:${p.id}`);
  return done;
}

/** It isn't in PayPal. They're told, and can say so again once it's sent. */
export async function notReceived(id: string): Promise<boolean> {
  const p = await prisma.planPayment.findUnique({ where: { id } });
  if (!p || !(await prisma.planPayment.deleteMany({ where: { id, confirmedAt: null } })).count) return false;
  await tellAdmins(p.agencyId, "We can't find your PayPal payment", `We looked for ${pounds(p.pence)} with the reference ${referenceOf(p.agencyId)}. Check it in PayPal, then tell us again in Accounts, Billing.`, `paypal-out:${p.id}`, true);
  return true;
}

/** Nothing is taken by itself, so admins are reminded before a month runs out, and again when it has. A month their voucher covers starts without asking. Runs with the daily job. */
export async function remindPayPal(most = 200): Promise<number> {
  if (!payPalEmail()) return 0;
  const now = Date.now();
  const near = { gt: new Date(now), lte: new Date(now + EARLY) };
  const some = await prisma.agency.findMany({
    where: { plan: { not: "enterprise" }, demoForId: null, planPayments: { none: { confirmedAt: null } }, OR: [{ paidUntil: { gt: new Date(now - GRACE_DAYS * DAY), lte: near.lte } }, { paidUntil: null, freeUntil: near }] },
    take: most,
  });
  let told = 0;
  for (const a of some) {
    if (a.payState === "active" || a.payState === "past_due") continue;
    const o = owing(a, planOf(a.nextPlan ?? a.plan).key);
    if (!o) continue;
    const late = o.kind === "start";
    const step = `${o.month}:${late ? 2 : 1}`;
    const claimed = await prisma.agency.updateMany({ where: { id: a.id, OR: [{ payTold: null }, { payTold: { lt: step } }] }, data: { payTold: step } });
    if (!claimed.count) continue;
    told++;
    if (!o.pence && a.paidUntil && !a.nextPlan) {
      const p = await prisma.planPayment.create({ data: { agencyId: a.id, plan: o.plan.key, kind: o.kind, month: o.month, pence: 0, share: o.share, until: o.until, voucher: voucherOf(a)?.code } });
      await confirmPayment(p.id, null);
      continue;
    }
    const stops = a.paidUntil && chargeDate(londonDay(new Date(a.paidUntil.getTime() + GRACE_DAYS * DAY)));
    await tellAdmins(a.id, late ? `${monthName(o.month)} isn't paid for yet` : `Pay for ${monthName(o.month)}`, `${o.plan.name} is ${pounds(o.pence)}. Pay by PayPal from Accounts, Billing.${late ? ` If it isn't paid by ${stops}, Swarmp stops and nothing new can be added.` : ""}`, "paypal-due", late);
  }
  return told;
}
