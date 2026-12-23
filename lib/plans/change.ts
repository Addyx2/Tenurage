import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

import { holding, movePlan, paying, startPaying, type Go } from "./billing";
import { saidPaid } from "./paypal";
import { chargeDate, freeForNow, isChoice, MOST_METER, payPalEmail, planOf, PLANS, storageOf, type PlanKey } from "./plans";
import { creditsUsed, peopleIn, prepaid, propertiesIn } from "./usage";

/** Why what an agency has doesn't fit in a plan, or null when it does. */
async function tooSmall(agencyId: string, key: PlanKey): Promise<string | null> {
  const plan = PLANS[key];
  const [agency, people, properties, files] = await Promise.all([prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { createdAt: true, freeUntil: true } }), peopleIn(agencyId), propertiesIn(agencyId), prisma.file.aggregate({ where: { agencyId }, _sum: { size: true } })]);
  const gb = storageOf(plan, freeForNow(agency));
  const over = [
    plan.people !== null && people > plan.people && `${people} people can sign in, and it has room for ${plan.people}`,
    plan.properties !== null && properties > plan.properties && `you have ${properties} properties, and it has room for ${plan.properties}`,
    Number(files._sum.size ?? 0) > gb * 1024 ** 3 && `your files take up more than its ${gb} GB`,
  ].filter(Boolean);
  return over.length ? `${plan.name} is too small for now: ${over.join("; ")}.` : null;
}

/** Moves an agency to a plan, or says where to go to pay for it. Callers check that an admin asked, and has seen what moving up costs (`when`, from costToMove). */
export async function choosePlan(by: Actor, key: string, when?: number): Promise<Saved & { url?: string }> {
  if (!isChoice(key)) return wrong("Choose one of the plans.");
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const agency = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId } });
  if (agency.plan === "enterprise") return wrong("Your plan was agreed with us, so get in touch to change it.");
  const pays = paying(agency);
  const ahead = prepaid(agency);
  if (agency.plan === key && !agency.nextPlan && (pays || ahead || freeForNow(agency))) return { ok: true, id: key };
  const no = await tooSmall(by.agencyId, key);
  if (no) return wrong(no);
  let url: string | undefined;
  if (pays) {
    const r = await movePlan(by, key, when);
    if (!r.ok) return r;
    url = r.url;
  } else if (ahead) {
    if (!payPalEmail()) return wrong(`Your plan is paid for until ${chargeDate(agency.paidUntil!.toISOString().slice(0, 10))}. You can change it then.`);
    if (PLANS[key].price! > planOf(agency.plan).price!) return freeForNow(agency) ? wrong("You've already paid for next month. You can move up once it starts.") : payFor(by, key);
    const same = agency.plan === key;
    await prisma.agency.update({ where: { id: by.agencyId }, data: { nextPlan: same ? null : key, nextPlanFrom: same ? null : agency.paidUntil } });
  } else if (freeForNow(agency)) {
    await prisma.agency.update({ where: { id: by.agencyId }, data: { plan: key } });
  } else {
    // It's theirs once Stripe says it's paid for.
    return payFor(by, key);
  }
  if (!url) await recordAudit(by, { action: "plan.change", summary: `Chose ${PLANS[key].name}`, targetType: "agency", targetId: by.agencyId, metadata: { from: agency.plan, to: key } });
  return { ok: true, id: key, url };
}

/** Where to go to start paying for a plan: the one they're on, unless they say. */
export async function payFor(by: Actor, key?: PlanKey): Promise<Saved & { url?: string }> {
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const plan = planOf(key ?? (await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId }, select: { plan: true } })).plan);
  if (!isChoice(plan.key)) return wrong("Your plan was agreed with us, so we'll send you a bill.");
  const no = await tooSmall(by.agencyId, plan.key);
  if (no) return wrong(no);
  if (payPalEmail()) return { ok: true, id: plan.key, url: `/accounts/billing/pay?plan=${plan.key}` };
  const r: Go = await startPaying(by, plan.key);
  return r.ok ? { ok: true, id: plan.key, url: r.url } : r;
}

/** An admin says they've paid by PayPal the amount they were shown, in pence. */
export async function paidByPayPal(by: Actor, key: string, seen: number) {
  if (!isChoice(key)) return wrong("Choose one of the plans.");
  const no = await tooSmall(by.agencyId, key);
  return no ? wrong(no) : saidPaid(by, key, seen);
}

/** The most the agency's meter may reach in a month, in whole pounds. 0 stops Swarmp when the included credits run out. */
export async function setMeterLimit(by: Actor, typed: string): Promise<Saved> {
  const limit = /^\d{1,5}$/.test(typed.trim()) ? Number(typed) : NaN;
  if (!(limit <= MOST_METER)) return wrong(`Enter whole pounds, from 0 to ${MOST_METER.toLocaleString("en-GB")}.`);
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  const { metered, meterLimit } = await creditsUsed(by.agencyId);
  if (limit < metered && limit < meterLimit) return wrong(`Your meter is already at £${metered.toFixed(2)} this month, so the lowest you can choose now is £${Math.min(Math.ceil(metered), meterLimit)}. You can choose less on the 1st.`);
  // Last month is worked out first, with the limit it had. Told again if the new limit is reached too.
  await holding(by.agencyId, (tx) => tx.agency.update({ where: { id: by.agencyId }, data: { meterLimit: limit, creditsTold: null } }));
  await recordAudit(by, { action: "plan.limit", summary: `Set the monthly spending limit to £${limit}`, targetType: "agency", targetId: by.agencyId });
  return { ok: true, id: by.agencyId };
}
