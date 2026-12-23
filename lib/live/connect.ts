import type { LiveCall } from "@prisma/client";

import { prisma } from "@/lib/db";
import { talkOn } from "@/lib/integrations/twilio";
import { hasFeature, spent } from "@/lib/plans/usage";
import { absoluteUrl } from "@/lib/url";

import { liveReady, sipAddress } from "./openai";

/** One call, at most. The phone network ends it, whatever else happens. */
export const MAX_CALL_S = 15 * 60;
export const livePath = (id: string, step: string) => `/api/webhooks/twilio/live/${id}/${step}`;

/** Every minute costs money and anyone can ring, so an agency and a caller each have a day's limit. */
const perAgency = () => Number(process.env.LIVE_CALLS_PER_DAY) || 50;
const PER_CALLER = 10;

/** Who answers calls to one of this agency's numbers, Swarmp Push's unless `line` is Reception's: the office alone, unless Swarmp can talk here, the plan has it and an admin has said so. */
export async function whoAnswers(agencyId: string, line?: string): Promise<"office" | "missed" | "swarmp"> {
  if (!liveReady()) return "office";
  const bot = await prisma.linkbot.findUnique({ where: { agencyId }, select: { calls: true, enabled: true, receptionNumber: true, receptionCalls: true } });
  // Reception answers its own number even when Swarmp Push is off.
  const choice = !bot ? null : line && line === bot.receptionNumber ? bot.receptionCalls : bot.enabled ? bot.calls : null;
  return (choice === "missed" || choice === "swarmp") && (await hasFeature(agencyId, "phone")) ? choice : "office";
}

/** What puts the person on the line through to Swarmp, or null when today's limit is reached or the month's credits are used up. */
export async function toSwarmp(agencyId: string, who: { phone: string | null; name?: string; line: string; pushCallId?: string }): Promise<string | null> {
  if (await spent(agencyId)) return null;
  const today = { agencyId, createdAt: { gte: new Date(Date.now() - 86_400_000) } };
  const [all, theirs] = await Promise.all([prisma.liveCall.count({ where: today }), who.phone ? prisma.liveCall.count({ where: { ...today, phone: who.phone } }) : 0]);
  if (all >= perAgency() || theirs >= PER_CALLER) {
    console.error(JSON.stringify({ event: "live_call_limit", agencyId }));
    return null;
  }
  const call: LiveCall = await prisma.liveCall.create({ data: { agencyId, phone: who.phone, name: who.name ?? "", line: who.line, pushCallId: who.pushCallId } });
  return talkOn(sipAddress(call.id), { seconds: MAX_CALL_S, action: await absoluteUrl(livePath(call.id, "after")), statusUrl: await absoluteUrl(livePath(call.id, "ended")) });
}
