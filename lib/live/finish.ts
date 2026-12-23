import type { LiveCall } from "@prisma/client";

import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { talkCost } from "@/lib/plans/rates";
import { spend } from "@/lib/plans/usage";
import { emailOffice, giveToTeam } from "@/lib/reception/enquiries";
import { nameOf, TEAMLINE, triage } from "@/lib/reception/triage";

import { MAX_CALL_S } from "./connect";
import { callerWords, enquiryFor, linesOf, sumUp } from "./think";

/** What the caller said themselves that always needs a person, whatever Swarmp made of it. */
const NEEDS_PERSON = new Set(["offer", "complaint"]);

/** What the call itself cost. Swarmp's part can't be longer than MAX_CALL_S, however late we hear that it ended. */
function callTook(call: LiveCall): number {
  if (!call.answeredAt) return 0;
  const left = call.handedAt ?? call.endedAt!;
  const talked = Math.min(left.getTime() - call.answeredAt.getTime(), MAX_CALL_S * 1000);
  const through = call.next === "THROUGH" ? Math.min(call.endedAt!.getTime() - left.getTime(), 60 * 60_000) : 0;
  return talkCost(talked, through, !!call.pushCallId);
}

/** A call is over: it's summed up in Reception, and given to Teamline when there's something left to do. Happens once, whoever notices first. */
export async function finish(id: string): Promise<void> {
  const claimed = await prisma.liveCall.updateMany({ where: { id, status: "TALKING" }, data: { status: "ENDED", endedAt: new Date(), relay: null } });
  if (!claimed.count) return;
  const call = await prisma.liveCall.findUniqueOrThrow({ where: { id }, include: { agency: true } });
  await spend(call.agencyId, "calls", callTook(call));
  const lines = linesOf(call);
  const words = callerWords(lines);
  if (!words && !call.enquiryId) return;
  const enquiryId = await enquiryFor(call, lines);
  const s = (words ? await sumUp(lines, call.agencyId, call.agency.name) : null) ?? { summary: words.slice(0, 600) || "They didn't say anything.", name: "", needsPerson: "Swarmp couldn't sum the call up. Read what was said" };
  // Read again: something may have been booked or passed on meanwhile.
  const now = await prisma.liveCall.update({ where: { id }, data: { summary: s.summary } });
  const t = triage(words);
  const through = now.next === "THROUGH";
  // Once they've spoken to the office, only what Swarmp left for someone is still to do.
  const why = through ? (now.followUp ?? "") : t.urgent ? "Sounds urgent" : now.next === "OFFICE" ? "Asked for a person, but nobody at the office answered" : NEEDS_PERSON.has(t.kind) ? t.reason : now.followUp || s.needsPerson;

  if (s.name) await prisma.enquiry.updateMany({ where: { id: enquiryId, name: "" }, data: { name: s.name.slice(0, 120) } });
  const left = now.followUp || (through ? "" : s.needsPerson);
  const message = [s.summary, left ? `For the team: ${left}.` : ""].filter(Boolean).join("\n\n");
  const e = await prisma.enquiry.update({ where: { id: enquiryId }, data: { message, kind: t.kind, urgent: t.urgent, pick: why ? "TEAM" : "AI", pickReason: why || (through ? "Put through to the office" : "Swarmp dealt with it on the phone") }, include: { applicant: true } });
  if (now.pushCallId) await prisma.pushCall.updateMany({ where: { id: now.pushCallId, reply: null }, data: { reply: s.summary } });
  if (!why) return void (await prisma.enquiry.updateMany({ where: { id: enquiryId, status: "AI" }, data: { status: "DONE", doneAt: new Date() } }));
  if (!(await giveToTeam(call.agencyId, enquiryId, null, ""))) return;
  await emailOffice(call.agencyId, `${t.urgent ? "Urgent call" : "Call"} for ${TEAMLINE}: ${nameOf(e)}`, `Swarmp spoke to ${nameOf(e)}${e.phone ? ` on ${displayPhone(e.phone)}` : ""}.${why === left ? "" : ` ${why}.`}\n\n${message}\n\nIt's in the ${TEAMLINE} inbox in Tenurage:`, `/reception/${e.id}`);
}

/** Calls nobody said had ended, such as when a server stopped part way. */
export async function finishLost(now = new Date()): Promise<void> {
  const lost = await prisma.liveCall.findMany({ where: { status: "TALKING", createdAt: { lt: new Date(now.getTime() - (MAX_CALL_S + 5 * 60) * 1000) } }, take: 5, select: { id: true } });
  await Promise.all(lost.map((c) => finish(c.id)));
}
