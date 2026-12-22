import { prisma } from "@/lib/db";
import { verifiedTwilioPost } from "@/lib/linkbot/twilio-request";
import { agencyLastInTouch, incomingCall } from "@/lib/push/call";

export const dynamic = "force-dynamic";

// Someone rings a Swarmp Push number: an agency's own, or "shared" for the shared one.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const checked = await verifiedTwilioPost(request);
  if ("response" in checked) return checked.response;
  const { fields } = checked;
  const agencyId = id === "shared" ? await agencyLastInTouch(fields.From) : ((await prisma.linkbot.findUnique({ where: { id }, select: { agencyId: true } }))?.agencyId ?? null);
  return incomingCall(agencyId, fields.To ?? "", fields, `/api/webhooks/twilio/voice/${id}`);
}
