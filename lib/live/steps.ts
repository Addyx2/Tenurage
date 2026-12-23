import { prisma } from "@/lib/db";
import { ukNumber } from "@/lib/integrations/phone";
import { dial, say, voice } from "@/lib/integrations/twilio";
import { forwardCost } from "@/lib/plans/rates";
import { spend } from "@/lib/plans/usage";
import { askForReply, toOffice, type Later } from "@/lib/push/call";
import { absoluteUrl } from "@/lib/url";

import { livePath } from "./connect";
import { finish } from "./finish";

// What the phone network asks about a call Swarmp talks on: what the caller
// hears once Swarmp has gone, and that it's over.

export const LIVE_STEPS = ["after", "ended", "through", "through-ended"] as const;
export type LiveStep = (typeof LIVE_STEPS)[number];

export const NOT_TOLD = "OpenAI never told Tenurage about the call";

/** Lets whoever is listening keep the last words first. */
const SETTLE_MS = () => Number(process.env.LIVE_SETTLE_MS) || 4_000;

export async function liveStep(id: string, step: LiveStep, fields: Record<string, string>, later: Later): Promise<Response> {
  const call = await prisma.liveCall.findUnique({ where: { id }, include: { agency: true } });
  if (!call) return new Response("Not found", { status: 404 });
  const wrapUp = () => later(async () => {
    await new Promise((r) => setTimeout(r, SETTLE_MS()));
    await finish(id);
  });

  if (step === "after") {
    // Swarmp never picked up: carry on as if it weren't there.
    if (call.status === "RINGING" || call.status === "FAILED") {
      // Still ringing: OpenAI never told us about it, so its webhook or project is set up wrong, or it turned the call away.
      const sip = [fields.DialCallStatus, fields.DialSipResponseCode].filter(Boolean).join(" ");
      const { count } = await prisma.liveCall.updateMany({ where: { id, status: "RINGING" }, data: { status: "FAILED", endedAt: new Date(), error: `${NOT_TOLD}${sip ? ` (${sip})` : ""}` } });
      if (count) console.error(JSON.stringify({ event: "live_never_arrived", callId: id, sip }));
      return call.pushCallId ? askForReply(call.pushCallId) : toOffice(call.agency, call.line, `/api/webhooks/twilio/live/${id}/through`);
    }
    if (call.next !== "OFFICE") {
      wrapUp();
      return voice(say("Thank you for calling. Goodbye."));
    }
    const phone = ukNumber(call.agency.phone);
    if (!phone || phone === call.line) {
      wrapUp();
      return voice(say("Sorry, I can't put you through just now. We'll let the office know you rang. Goodbye."));
    }
    return voice(dial(phone, call.line, await absoluteUrl(livePath(id, "through")), await absoluteUrl(livePath(id, "through-ended"))));
  }

  if (step === "ended") {
    // Being put through is still going on.
    if (call.next !== "OFFICE") wrapUp();
    return new Response(null, { status: 204 });
  }

  const status = step === "through" ? fields.DialCallStatus : fields.CallStatus;
  if (status === "completed") await prisma.liveCall.updateMany({ where: { id, status: "TALKING" }, data: { next: "THROUGH" } });
  // Swarmp never picked up and the office did, so there's no talk for finish to count.
  if (step === "through" && status === "completed" && call.status === "FAILED") await spend(call.agencyId, "calls", forwardCost(Number(fields.DialCallDuration ?? 0) * 1000));
  wrapUp();
  if (step === "through-ended") return new Response(null, { status: 204 });
  return status === "completed" ? voice() : voice(say("Sorry, nobody can take your call just now. We'll let them know you rang. Goodbye."));
}
