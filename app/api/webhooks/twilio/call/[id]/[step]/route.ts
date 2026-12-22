import { after } from "next/server";

import { verifiedTwilioPost } from "@/lib/linkbot/twilio-request";
import { callStep, STEPS, type Step } from "@/lib/push/call";

export const dynamic = "force-dynamic";

// A call Swarmp Push is making: Twilio asks what to say at each step, and says how it ended.
export async function POST(request: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  const { id, step } = await params;
  const checked = await verifiedTwilioPost(request);
  if ("response" in checked) return checked.response;
  if (!STEPS.includes(step as Step)) return new Response("Not found", { status: 404 });
  return callStep(id, step as Step, checked.fields, (work) => after(work));
}
