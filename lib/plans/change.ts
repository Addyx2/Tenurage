import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

import { freeForNow, isChoice, MOST_METER, PLANS, storageOf } from "./plans";
import { peopleIn, propertiesIn } from "./usage";

/** Moves an agency to a plan. Callers check that an admin asked. */
export async function choosePlan(by: Actor, key: string): Promise<Saved> {
  if (!isChoice(key)) return wrong("Choose one of the plans.");
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  // Taking payment goes here, before the plan changes, once there's a provider.
  if (!freeForNow()) return wrong("Plans can't be changed here yet, because paying isn't set up.");
  const plan = PLANS[key];
  const agency = await prisma.agency.findUniqueOrThrow({ where: { id: by.agencyId }, select: { plan: true } });
  if (agency.plan === key) return { ok: true, id: key };
  if (agency.plan === "enterprise") return wrong("Your plan was agreed with us, so get in touch to change it.");
  const [people, properties, files] = await Promise.all([peopleIn(by.agencyId), propertiesIn(by.agencyId), prisma.file.aggregate({ where: { agencyId: by.agencyId }, _sum: { size: true } })]);
  const over = [
    plan.people !== null && people > plan.people && `${people} people can sign in, and it has room for ${plan.people}`,
    plan.properties !== null && properties > plan.properties && `you have ${properties} properties, and it has room for ${plan.properties}`,
    Number(files._sum.size ?? 0) > storageOf(plan) * 1024 ** 3 && `your files take up more than its ${storageOf(plan)} GB`,
  ].filter(Boolean);
  if (over.length) return wrong(`${plan.name} is too small for now: ${over.join("; ")}.`);
  await prisma.agency.update({ where: { id: by.agencyId }, data: { plan: key } });
  await recordAudit(by, { action: "plan.change", summary: `Changed plan to ${plan.name}`, targetType: "agency", targetId: by.agencyId, metadata: { from: agency.plan, to: key } });
  return { ok: true, id: key };
}

/** The most the agency's meter may reach in a month, in whole pounds. 0 stops Swarmp when the included credits run out. */
export async function setMeterLimit(by: Actor, typed: string): Promise<Saved> {
  const limit = /^\d{1,5}$/.test(typed.trim()) ? Number(typed) : NaN;
  if (!(limit <= MOST_METER)) return wrong(`Enter whole pounds, from 0 to ${MOST_METER.toLocaleString("en-GB")}.`);
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  // Told again if the new limit is reached too.
  await prisma.agency.update({ where: { id: by.agencyId }, data: { meterLimit: limit, creditsTold: null } });
  await recordAudit(by, { action: "plan.limit", summary: `Set the monthly spending limit to £${limit}`, targetType: "agency", targetId: by.agencyId });
  return { ok: true, id: by.agencyId };
}
