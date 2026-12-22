import { after } from "next/server";

import { verifiedTwilioPost } from "@/lib/linkbot/twilio-request";
import { LIVE_STEPS, liveStep, type LiveStep } from "@/lib/live/steps";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A call Swarmp talks on: Twilio asks what the caller hears once it has gone, and says when it's over.
export async function POST(request: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  const { id, step } = await params;
  const checked = await verifiedTwilioPost(request);
  if ("response" in checked) return checked.response;
  if (!LIVE_STEPS.includes(step as LiveStep)) return new Response("Not found", { status: 404 });
  return liveStep(id, step as LiveStep, checked.fields, (work) => after(work));
}
