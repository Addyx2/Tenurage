import type { Agency, Property } from "@prisma/client";

import { prisma } from "@/lib/db";
import { demoHome } from "@/lib/demo/is";
import { sendToInbox } from "@/lib/teamline/inbox";
import { londonDay } from "@/lib/time";

import { CHOICES, creditsOf, freeForNow, meterLimitOf, notInPlan, planOf, storageOf, type Feature, type Plan } from "./plans";
import { credits, POUND } from "./rates";

// What an agency has used of its plan, and whether there's room for more.
// Everything that adds a person, a property or a file, or spends money on
// AI, texts or calls, asks here first.

/** What credits were spent on, as the plan page names it. */
export const SPENT_ON = {
  swarmp: "Asking Swarmp",
  reception: "Answering enquiries",
  docs: "Writing and reading documents",
  walkthroughs: "Walkthroughs",
  assets: "Looking up and pricing assets",
  texts: "Texts",
  calls: "Calls",
} as const;
export type SpentOn = keyof typeof SPENT_ON;

/** What an agency's plan and payments say about it. */
export type Paying = Pick<Agency, "plan" | "meterLimit" | "payState" | "payDue" | "creditsMonth" | "creditsGiven" | "paidFrom" | "createdAt" | "freeUntil" | "paidUntil" | "demoForId">;
const PAYING = { plan: true, meterLimit: true, payState: true, payDue: true, creditsMonth: true, creditsGiven: true, paidFrom: true, createdAt: true, freeUntil: true, paidUntil: true, demoForId: true } as const;
const agencyOf = (agencyId: string): Promise<Paying> => prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: PAYING });

/** How long a plan carries on after a payment fails, while Stripe tries again. */
export const GRACE_DAYS = 14;
/**
 * Paid by PayPal, a month at a time, up to this moment or later. Nothing more can
 * be charged until they send it, so there's no meter.
 */
export const prepaid = (a: Pick<Agency, "payState" | "paidUntil">, now = new Date()) => a.payState !== "active" && a.payState !== "past_due" && !!a.paidUntil && now < a.paidUntil;
/**
 * free: it doesn't pay yet. paid: it does, or its plan was agreed by hand. late:
 * its last payment failed, so it keeps its credits but adds nothing to its
 * meter. none: it hasn't paid, so Swarmp rests and nothing can be added, but
 * everything there can still be read, changed and downloaded.
 */
export type Standing = "free" | "paid" | "late" | "none";
export function standing(a: Paying, now = new Date()): Standing {
  // A demo never pays. What its AI costs is its owner's agency's, and stops when theirs does: see `spent`.
  if (a.demoForId) return "paid";
  if (freeForNow(a)) return "free";
  if (planOf(a.plan).price === null || a.payState === "active" || prepaid(a, now)) return "paid";
  // For PayPal it's the day the last month paid for ran out.
  const due = a.payState === "past_due" ? a.payDue : a.paidUntil;
  return due && now.getTime() - due.getTime() < GRACE_DAYS * 86_400_000 ? "late" : "none";
}
export const UNPAID = "Your agency isn't paying for a plan yet. An admin can choose one in Accounts.";

export const agencyPlan = async (agencyId: string): Promise<Plan> => planOf((await agencyOf(agencyId)).plan);
/** Why the agency can't use something, or null when it can. */
export async function locked(agencyId: string, feature: Feature): Promise<string | null> {
  const a = await agencyOf(agencyId);
  return standing(a) === "none" ? UNPAID : planOf(a.plan).features.includes(feature) ? null : notInPlan(feature);
}
export const hasFeature = async (agencyId: string, feature: Feature) => !(await locked(agencyId, feature));

/** Sold and withdrawn properties stay on record without taking a place. */
const GONE = ["SOLD", "WITHDRAWN"];
export const countsAsProperty = (p: Pick<Property, "status">) => !GONE.includes(p.status);

export const peopleIn = (agencyId: string) => prisma.user.count({ where: { agencyId, deactivatedAt: null } });
export const propertiesIn = (agencyId: string) => prisma.property.count({ where: { agencyId, status: { notIn: GONE } } });

/** Why a sold or withdrawn property can't go back on the books, or null when it can. */
export async function noRoomBack(agencyId: string, propertyId: string, status: string): Promise<string | null> {
  if (!countsAsProperty({ status })) return null;
  const p = await prisma.property.findFirst({ where: { id: propertyId, agencyId }, select: { status: true } });
  return p && !countsAsProperty(p) ? full(agencyId, "properties") : null;
}

/** How many more there's room for. */
export async function roomFor(agencyId: string, what: "people" | "properties"): Promise<number> {
  const a = await agencyOf(agencyId);
  if (standing(a) === "none") return 0;
  const most = planOf(a.plan)[what];
  return most === null ? Infinity : Math.max(0, most - (await (what === "people" ? peopleIn : propertiesIn)(agencyId)));
}

/** Why one more can't be added, or null when it can. */
export async function full(agencyId: string, what: "people" | "properties"): Promise<string | null> {
  if ((await roomFor(agencyId, what)) > 0) return null;
  const a = await agencyOf(agencyId);
  if (standing(a) === "none") return UNPAID;
  const plan = planOf(a.plan);
  const n = plan[what];
  const next = CHOICES.find((p) => (p[what] ?? Infinity) > (n ?? 0));
  const most = what === "people" ? `${n} ${n === 1 ? "person" : "people"}` : `${n} properties`;
  return `${plan.name} has room for ${most}, and you're using ${n === 1 ? "it" : "them all"}. ${next ? `${next.name} has room for ${next[what]}. ` : ""}An admin can change plan in Accounts.`;
}

/** Bytes. 0 when the agency isn't paying for a plan. */
export async function storageLimit(agencyId: string): Promise<number> {
  const a = await agencyOf(agencyId);
  return standing(a) === "none" ? 0 : storageOf(planOf(a.plan), freeForNow(a)) * 1024 ** 3;
}

/** The first of this month in London, when credits last started again. */
export const monthStart = (day = londonDay()) => new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
/** "2027-01" */
export const monthOf = (at: Date = new Date()) => londonDay(at).slice(0, 7);
/** "1 February": when they next do. */
export function creditsRestart(day = londonDay()): string {
  const [y, m] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(Date.UTC(y!, m!, 1)));
}

export interface Credits {
  /** Pounds used this month, and how many come with the plan. */
  used: number;
  included: number;
  /** What's gone past the included ones, and the most that may. Always 0 while Tenurage is free. */
  metered: number;
  meterLimit: number;
  standing: Standing;
  by: { on: SpentOn; pounds: number; times: number }[];
}

/** Pounds of credits a plan comes with in a month. An agency that started or moved up part of the way through one has a share for the days left, as it paid for those. */
const givenIn = (a: Paying, month: string) => (a.creditsMonth === month && a.creditsGiven !== null && !freeForNow(a) ? a.creditsGiven / 100 : creditsOf(planOf(a.plan), freeForNow(a)));

/** Pounds of credits used in a month. */
export async function creditsIn(tx: Pick<typeof prisma, "creditUse">, agencyId: string, month: string): Promise<number> {
  const [y, m] = month.split("-").map(Number);
  const sum = await tx.creditUse.aggregate({ where: { agencyId, day: { gte: new Date(`${month}-01T00:00:00Z`), lt: new Date(Date.UTC(y!, m!, 1)) } }, _sum: { amount: true } });
  return Number(sum._sum.amount ?? 0) / POUND;
}

/** Pounds past its credits in a month that's over or being closed, to go on its bill. Call it before anything about the plan changes. */
export async function meteredIn(tx: Pick<typeof prisma, "creditUse">, agencyId: string, a: Paying, month: string): Promise<number> {
  // Free months, and any before it paid, are never billed.
  if (freeForNow(a) || !a.paidFrom || month < monthOf(a.paidFrom)) return 0;
  const past = Math.max(0, (await creditsIn(tx, agencyId, month)) - givenIn(a, month));
  // Work under way at the limit runs a little over it. They chose the limit, so that's on us.
  return Math.min(past, meterLimitOf(planOf(a.plan), a.meterLimit, null));
}

export async function creditsUsed(agencyId: string): Promise<Credits> {
  const [agency, rows] = await Promise.all([
    agencyOf(agencyId),
    prisma.creditUse.groupBy({ by: ["kind"], where: { agencyId, day: { gte: monthStart() } }, _sum: { amount: true, times: true } }),
  ]);
  const plan = planOf(agency.plan);
  const by = rows.map((r) => ({ on: r.kind as SpentOn, pounds: Number(r._sum.amount ?? 0) / POUND, times: Number(r._sum.times ?? 0) })).sort((a, b) => b.pounds - a.pounds);
  const used = by.reduce((sum, b) => sum + b.pounds, 0);
  const state = standing(agency);
  const included = state === "none" ? 0 : givenIn(agency, monthOf());
  const meterLimit = state === "paid" && !prepaid(agency) ? meterLimitOf(plan, agency.meterLimit, null) : 0;
  return { used, included, metered: state === "free" || state === "none" ? 0 : Math.max(0, used - included), meterLimit, standing: state, by };
}

const stops = (c: Credits) => c.used >= c.included + c.meterLimit;
/** Said where there's no room for why. */
export const SPENT = "Swarmp has reached this month's limit";
/** Why nothing more can be spent, or null when it can. One piece of work may run a little over, because what it costs is only known afterwards. */
export async function spent(agencyId: string): Promise<string | null> {
  const c = await creditsUsed((await demoHome(agencyId)) ?? agencyId);
  if (!stops(c)) return null;
  if (c.standing === "none") return UNPAID;
  return c.meterLimit ? `This month's spending limit of £${c.meterLimit} past your plan's credits is reached. An admin can raise it in Accounts.` : `This month's Swarmp credits are used up. They start again on ${creditsRestart()}. An admin can see what they went on in Accounts.`;
}

/** Takes the price of something from the agency's credits, or adds it to its meter once they're gone. `times` is 0 for more of something already counted. It never throws: the work is already done. */
export async function spend(spender: string, on: SpentOn, usd: number, times = 1): Promise<void> {
  const amount = credits(usd);
  if (!(amount > 0)) return;
  // A demo's texts go nowhere, and cost nothing. Its AI is real, so its owner's agency pays.
  const home = await demoHome(spender).catch(() => null);
  if (home && (on === "texts" || on === "calls")) return;
  const agencyId = home ?? spender;
  const at = { agencyId, day: new Date(`${londonDay()}T00:00:00Z`), kind: on };
  try {
    await prisma.creditUse.upsert({ where: { agencyId_day_kind: at }, create: { ...at, amount, times }, update: { amount: { increment: amount }, times: { increment: times } } });
    await warn(agencyId);
  } catch (error) {
    console.error(JSON.stringify({ event: "credits_not_counted", agencyId, on, amount, error: String(error).slice(0, 300) }));
  }
}

const NEAR = 0.8;
/** Tells the admins once a month at each step: most of the credits gone, the meter running, and everything stopped. */
async function warn(agencyId: string) {
  const c = await creditsUsed(agencyId);
  if (c.standing === "none") return;
  const step = stops(c) ? 3 : c.used >= c.included ? 2 : c.used >= c.included * NEAR ? 1 : 0;
  if (!step) return;
  const month = londonDay().slice(0, 7);
  const now = `${month}:${step}`;
  const claimed = await prisma.agency.updateMany({ where: { id: agencyId, OR: [{ creditsTold: null }, { creditsTold: { lt: now } }] }, data: { creditsTold: now } });
  if (!claimed.count) return;
  const included = `£${c.included} of Swarmp credits`;
  const [title, body] =
    step === 3
      ? ["Swarmp has stopped for this month", c.meterLimit ? `Your spending limit of £${c.meterLimit} is reached. Raise it in Accounts to carry on.` : `Your ${included} are used up. They start again on ${creditsRestart()}.`]
      : step === 2
        ? ["Your Swarmp meter is running", `This month's ${included} are used up, so what Swarmp does now is added to your bill, up to your limit of £${c.meterLimit}. Change the limit in Accounts.`]
        : ["Most of this month's Swarmp credits are used", `You've used £${c.used.toFixed(2)} of ${included}. ${c.meterLimit ? `Past that, it's added to your bill, up to your limit of £${c.meterLimit}.` : `Swarmp stops when they run out, until ${creditsRestart()}.`}`];
  const admins = await prisma.user.findMany({ where: { agencyId, role: "ADMIN", deactivatedAt: null }, select: { id: true } });
  await Promise.all(admins.map((a) => sendToInbox(agencyId, { from: "swarmp", kind: "task", title: title!, body, href: "/accounts/billing", userId: a.id, key: `credits:${month}:${a.id}` })));
}
