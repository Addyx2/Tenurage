// The Cornerstone plans: what each costs and what it comes with. Every number
// an agency sees or is held to comes from here, so a price or a limit is
// changed in this file and nowhere else. What things cost Tenurage is in
// rates.ts.

import { londonDay } from "@/lib/time";

/** Parts of Tenurage that only come with some plans. */
export type Feature = "skills" | "phone";
export type PlanKey = "solo" | "mega" | "ultra" | "enterprise";

export interface Plan {
  key: PlanKey;
  name: string;
  /** Pounds a month. Null when it's agreed with each agency. */
  price: number | null;
  for: string;
  /** Null for no limit. */
  people: number | null;
  properties: number | null;
  /** Pounds of Swarmp credits a month, at the prices agencies pay (rates.ts). */
  credits: number;
  storageGb: number;
  features: Feature[];
  /** What the pricing page lists under the numbers. */
  extras: string[];
}

export const PLANS: Record<PlanKey, Plan> = {
  solo: {
    key: "solo", name: "Cornerstone Solo", price: 49, for: "One person: a landlord with a few homes, or an agent starting out",
    people: 1, properties: 5, credits: 10, storageGb: 5, features: [],
    extras: ["Swarmp, your AI assistant", "Reception: enquiries answered and booked in for you", "Texts and calls from your own UK mobile number", "Rent tracking, and who's late", "Certificate dates, with reminders", "3D walkthroughs and move-in checks", "Repairs, from report to fixed"],
  },
  mega: {
    key: "mega", name: "Cornerstone Mega", price: 129, for: "Letting and estate agencies",
    people: 10, properties: 50, credits: 60, storageGb: 100, features: ["skills"],
    extras: ["Everything in Solo", "Compliance for every home: certificates, deposits and notices, with reminders before each is due", "Teamline: a shared inbox and chat for the office", "Skills: teach Swarmp how your office works"],
  },
  ultra: {
    key: "ultra", name: "Cornerstone Ultra", price: 499, for: "Busy offices",
    people: 40, properties: 300, credits: 250, storageGb: 500, features: ["skills", "phone"],
    extras: ["Everything in Mega", "Swarmp answers your phone, day and night", "Help moving in", "Priority support"],
  },
  // Set on an agency by hand, once it's agreed. Its credits and storage are where that conversation starts.
  enterprise: {
    key: "enterprise", name: "Cornerstone Enterprise", price: null, for: "Large teams and several branches",
    people: null, properties: null, credits: 250, storageGb: 500, features: ["skills", "phone"],
    extras: ["Everything in Ultra", "As many people and properties as you need", "Credits and storage to suit"],
  },
};

/** The ones an agency can choose for itself, cheapest first. */
export const CHOICES: Plan[] = [PLANS.solo, PLANS.mega, PLANS.ultra];
export const isChoice = (key: unknown): key is PlanKey => CHOICES.some((p) => p.key === key);
export const planOf = (key: string): Plan => (Object.hasOwn(PLANS, key) ? PLANS[key as PlanKey] : PLANS.solo);

export const stripeReady = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);

/**
 * The day charging starts, "2027-03-01", or null while nobody has chosen one.
 * It's CHARGE_AGENCIES, moved on to the first of a month because that's when
 * credits and bills start again. Without Stripe there's no way to pay, so it
 * counts for nothing. Setting it tells every agency (tellCharging in
 * billing.ts), and the terms promise them 30 days' notice, so set it further
 * off than that.
 */
export function chargeFrom(): string | null {
  const day = process.env.CHARGE_AGENCIES?.trim() ?? "";
  if (!stripeReady() || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day)) return null;
  if (day.endsWith("-01")) return day;
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1)).toISOString().slice(0, 10);
}
/** "1 March 2027" */
export const chargeDate = (day: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));

/**
 * Nobody pays until that day. Before it any plan can be chosen for nothing, so
 * each agency's credits and storage stop at these whichever it chooses, and
 * nothing goes on its meter.
 */
const FREE = { credits: 10, storageGb: 5 };
export function freeForNow(): typeof FREE | null {
  const from = chargeFrom();
  return from && londonDay() >= from ? null : FREE;
}

/** Pounds of credits that come with the plan each month. */
export const creditsOf = (plan: Plan) => Math.min(plan.credits, freeForNow()?.credits ?? Infinity);
export const storageOf = (plan: Plan) => Math.min(plan.storageGb, freeForNow()?.storageGb ?? Infinity);

/** The most an agency can let its meter reach in a month, in pounds. */
export const MOST_METER = 5_000;
/** How far past its included credits an agency has said it can go in a month. Until it says, at most the price of its plan again, so a first bill is never more than double. */
export const meterLimitSet = (plan: Plan, chosen: number | null) => chosen ?? plan.price ?? PLANS.ultra.price!;
/** How far it can go now: nowhere, while Tenurage is free. */
export const meterLimitOf = (plan: Plan, chosen: number | null) => (freeForNow() ? 0 : meterLimitSet(plan, chosen));

/** The cheapest plan with a feature. */
export const firstWith = (feature: Feature): Plan => CHOICES.find((p) => p.features.includes(feature))!;
export const FEATURE_NAMES: Record<Feature, string> = { skills: "Writing your own skills", phone: "Swarmp answering the phone" };
export const notInPlan = (feature: Feature) => `${FEATURE_NAMES[feature]} comes with ${firstWith(feature).name}. An admin can change plan in Accounts.`;

const many = (n: number | null, one: string, more: string) => (n === null ? `Unlimited ${more}` : n === 1 ? `1 ${one}` : `Up to ${n} ${more}`);
/** "Up to 3 people": the limits, in words. */
export const limitWords = (p: Plan) => ({ people: many(p.people, "person", "people"), properties: many(p.properties, "property", "properties"), credits: `£${p.credits} of Swarmp credits a month`, storage: `${p.storageGb} GB in Docs` });
