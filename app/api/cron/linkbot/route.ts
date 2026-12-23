import { timingSafeEqual } from "node:crypto";

import { tickRecalls } from "@/lib/assets/recalls";
import { syncStaleReapit } from "@/lib/integrations/reapit";
import { tick } from "@/lib/linkbot/campaign";
import { retryWaitingNumbers } from "@/lib/linkbot/number";
import { tickPayments } from "@/lib/payments/bank";
import { tellCharging } from "@/lib/plans/billing";
import { remindPayPal } from "@/lib/plans/paypal";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: Request): boolean {
  if (!process.env.CRON_SECRET) return false;
  const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Moves Swarmp Push on (next waves, reminders, feedback, numbers still being set up)
// syncs Reapit for agencies due their daily sync, reads linked banks for rent, checks assets for recalls, and tells agencies when charging starts or a month needs paying for. Call it every few minutes
// with `Authorization: Bearer $CRON_SECRET` (Vercel cron or any scheduler).
// Without it Swarmp Push still moves on whenever the office uses Tenurage or a text arrives.
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) return Response.json({ error: "CRON_SECRET isn't set, so this scheduled run is off." }, { status: 503 });
  if (!authorised(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  const started = Date.now();
  await tick();
  await tellCharging();
  await remindPayPal();
  await retryWaitingNumbers();
  // Stop starting new syncs with time to finish the last one; the rest go on the next run.
  await syncStaleReapit(new Date(), 100, () => Date.now() - started < 30_000);
  await tickPayments(new Date(), 100, () => Date.now() - started < 40_000);
  await tickRecalls(new Date(), 40, () => Date.now() - started < 45_000);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
