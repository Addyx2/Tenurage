import Link from "next/link";
import { redirect } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, subtleButtonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { costToMove } from "@/lib/plans/billing";
import { isChoice, PLANS } from "@/lib/plans/plans";
import { creditsRestart } from "@/lib/plans/usage";

import { choosePlanAction } from "../actions";

export const metadata = { title: "Change plan" };
export const dynamic = "force-dynamic";

/** What moving up a plan costs today, before anyone agrees to it. */
export default async function ChangePlanPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const user = await requireAdmin();
  const { plan: key } = await searchParams;
  const cost = isChoice(key) ? await costToMove(user.agencyId, key).catch(() => null) : null;
  if (!isChoice(key) || !cost) redirect("/accounts/billing");
  const plan = PLANS[key];
  const today = `£${(cost.pence / 100).toFixed(2)}`;
  return (
    <>
      <PageTitle title={`Move to ${plan.name.replace("Cornerstone ", "")}.`} subtitle={`${today} today.`} />
      <Card className="max-w-xl p-6">
        <p className="text-[15px] leading-relaxed text-slate-600">That&apos;s for the rest of this month, less what you&apos;ve already paid. From {creditsRestart()}, it&apos;s <strong className="font-medium text-slate-900">£{plan.price} a month</strong>. You also get a share of its extra credits for the days left.</p>
        <form action={choosePlanAction} className="mt-6 flex flex-wrap gap-2">
          <input type="hidden" name="plan" value={plan.key} />
          <input type="hidden" name="when" value={cost.when} />
          <button className={buttonClass}>Pay {today} and move</button>
          <Link href="/accounts/billing" className={subtleButtonClass}>Cancel</Link>
        </form>
      </Card>
    </>
  );
}
