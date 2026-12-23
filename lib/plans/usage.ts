import type { Property } from "@prisma/client";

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

export const agencyPlan = async (agencyId: string): Promise<Plan> => planOf((await prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { plan: true } })).plan);
export const hasFeature = async (agencyId: string, feature: Feature) => (await agencyPlan(agencyId)).features.includes(feature);
/** Why the agency can't use something, or null when it can. */
export const locked = async (agencyId: string, feature: Feature) => ((await hasFeature(agencyId, feature)) ? null : notInPlan(feature));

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
  const plan = await agencyPlan(agencyId);
  const most = plan[what];
  return most === null ? Infinity : Math.max(0, most - (await (what === "people" ? peopleIn : propertiesIn)(agencyId)));
}

/** Why one more can't be added, or null when it can. */
export async function full(agencyId: string, what: "people" | "properties"): Promise<string | null> {
  if ((await roomFor(agencyId, what)) > 0) return null;
  const plan = await agencyPlan(agencyId);
  const n = plan[what];
  const next = CHOICES.find((p) => (p[what] ?? Infinity) > (n ?? 0));
  const most = what === "people" ? `${n} ${n === 1 ? "person" : "people"}` : `${n} properties`;
  return `${plan.name} has room for ${most}, and you're using ${n === 1 ? "it" : "them all"}. ${next ? `${next.name} has room for ${next[what]}. ` : ""}An admin can change plan in Accounts.`;
}

/** Bytes. */
export const storageLimit = async (agencyId: string) => storageOf(await agencyPlan(agencyId)) * 1024 ** 3;

/** The first of this month in London, when credits last started again. */
export const monthStart = (day = londonDay()) => new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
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
  by: { on: SpentOn; pounds: number; times: number }[];
}

export async function creditsUsed(agencyId: string): Promise<Credits> {
  const [agency, rows] = await Promise.all([
    prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { plan: true, meterLimit: true } }),
    prisma.creditUse.groupBy({ by: ["kind"], where: { agencyId, day: { gte: monthStart() } }, _sum: { amount: true, times: true } }),
  ]);
  const plan = planOf(agency.plan);
  const by = rows.map((r) => ({ on: r.kind as SpentOn, pounds: Number(r._sum.amount ?? 0) / POUND, times: Number(r._sum.times ?? 0) })).sort((a, b) => b.pounds - a.pounds);
  const used = by.reduce((sum, b) => sum + b.pounds, 0);
  const included = creditsOf(plan);
  return { used, included, metered: freeForNow() ? 0 : Math.max(0, used - included), meterLimit: meterLimitOf(plan, agency.meterLimit), by };
}

const stops = (c: Credits) => c.used >= c.included + c.meterLimit;
/** Said where there's no room for why. */
export const SPENT = "Swarmp has reached this month's limit";
/** Why nothing more can be spent, or null when it can. One piece of work may run a little over, because what it costs is only known afterwards. */
export async function spent(agencyId: string): Promise<string | null> {
  const c = await creditsUsed((await demoHome(agencyId)) ?? agencyId);
  if (!stops(c)) return null;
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
