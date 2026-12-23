import type Stripe from "stripe";

import { hear, stripe } from "@/lib/plans/billing";
import { stripeReady } from "@/lib/plans/plans";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stripe says something changed: a payment, a card, a plan ending. */
export async function POST(request: Request) {
  if (!stripeReady()) return new Response("Not found", { status: 404 });
  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    await hear(event);
  } catch (error) {
    // Anything but a 200, and Stripe sends it again.
    console.error(JSON.stringify({ event: "stripe_webhook_failed", type: event.type, id: event.id, error: String(error).slice(0, 300) }));
    return new Response("Try again", { status: 500 });
  }
  return new Response(null, { status: 200 });
}
