import { prisma } from "@/lib/db";
import { nextTextingTime } from "@/lib/time";

// Whether an agency is a demo: see lib/demo/index.ts. Kept apart so anything can ask.

/** The number a demo says it texts from. It's one Ofcom keeps for drama, so it's nobody's. */
export const DEMO_NUMBER = "+447700900888";
export const NOT_IN_DEMO = "That's switched off in the demo, so nothing here touches anything real.";
/** Email addresses in a demo end with this, which can never receive anything. */
export const DEMO_EMAIL = "@demo.invalid";

/** The real agency of whoever opened this demo, or null when it isn't one. */
export async function demoHome(agencyId: string): Promise<string | null> {
  const a = await prisma.agency.findUnique({ where: { id: agencyId }, select: { demoFor: { select: { agencyId: true } } } });
  return a?.demoFor?.agencyId ?? null;
}
export const isDemo = async (agencyId: string): Promise<boolean> => (await demoHome(agencyId)) !== null;

/** When Swarmp Push may next text people. A demo texts nobody, so it can be shown at any hour. */
export const textingFrom = async (agencyId: string, at: Date = new Date()): Promise<Date> => ((await isDemo(agencyId)) ? at : nextTextingTime(at));
