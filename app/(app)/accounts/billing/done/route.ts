import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth";
import { backFromStripe } from "@/lib/plans/billing";

export const dynamic = "force-dynamic";

/** Where Stripe sends someone back to. What they did there is read from Stripe, not from this address. */
export async function GET(request: Request) {
  const user = await requireAdmin();
  const session = new URL(request.url).searchParams.get("session");
  try {
    await backFromStripe(user.agencyId, session && /^cs_\w+$/.test(session) ? session : null);
  } catch (error) {
    // Its webhook brings the same news.
    console.error(JSON.stringify({ event: "stripe_return_failed", agencyId: user.agencyId, error: String(error).slice(0, 300) }));
  }
  revalidatePath("/", "layout");
  redirect(`/accounts/billing${session ? "?saved=paid" : ""}`);
}
