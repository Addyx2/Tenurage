import Link from "next/link";
import { redirect } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, inputClass, subtleButtonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { voucherOf } from "@/lib/plans/billing";
import { owing, referenceOf, waitingFor } from "@/lib/plans/paypal";
import { chargeDate, isChoice, payPalEmail } from "@/lib/plans/plans";

import { saidPaidAction, voucherAction } from "../actions";

export const metadata = { title: "Pay by PayPal" };
export const dynamic = "force-dynamic";

/** What to send by PayPal, where to, and what to write on it. */
export default async function PayPage({ searchParams }: { searchParams: Promise<{ plan?: string; error?: string; saved?: string }> }) {
  const user = await requireAdmin();
  const { plan: key, error, saved } = await searchParams;
  const to = payPalEmail();
  const o = to && isChoice(key) ? owing(user.agency, key) : null;
  if (!to || !o || (await waitingFor(user.agencyId))) redirect("/accounts/billing");
  const amount = `£${(o.pence / 100).toFixed(2)}`;
  const until = chargeDate(o.until.toISOString().slice(0, 10));
  const voucher = voucherOf(user.agency);
  return (
    <>
      <PageTitle title={o.pence ? `Pay ${amount}.` : "Nothing to pay."} subtitle={`${o.plan.name}, until ${until}.`} />
      <Card className="max-w-xl p-6">
        {error ? <p role="alert" className="mb-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        {saved ? <p role="status" className="mb-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Your voucher is on.</p> : null}
        {o.pence ? (
          <>
            <p className="text-[15px] leading-relaxed text-slate-600">In PayPal, send exactly this amount, with the reference as the note. If PayPal asks what it&apos;s for, choose goods or services.</p>
            <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
              {[["Amount", amount], ["Send it to", to], ["Reference", referenceOf(user.agencyId)]].map(([what, value]) => <div key={what} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3"><dt className="text-slate-500">{what}</dt><dd className="tabular select-all break-all font-medium text-slate-900">{value}</dd></div>)}
            </dl>
            <p className="mt-5 text-sm leading-relaxed text-slate-600">{o.kind === "more" ? "That's the difference for the days left. Your new plan starts" : o.kind === "next" ? "That's for the whole month. Your plan carries on" : `That's for ${o.share < 1 ? "the rest of" : "all of"} this month. Your plan starts`} once we&apos;ve found your payment, and we&apos;ll tell you when we have. Nothing is taken by itself: we&apos;ll remind you before the next month.</p>
          </>
        ) : <p className="text-[15px] leading-relaxed text-slate-600">Your voucher covers this month, so there&apos;s nothing to send. We&apos;ll tell you before you have anything to pay.</p>}
        <form action={saidPaidAction} className="mt-6 flex flex-wrap gap-2">
          <input type="hidden" name="plan" value={o.plan.key} />
          <input type="hidden" name="pence" value={o.pence} />
          <button className={buttonClass}>{o.pence ? "I've sent it" : `Start ${o.plan.name.replace("Cornerstone ", "")}`}</button>
          <Link href="/accounts/billing" className={subtleButtonClass}>Cancel</Link>
        </form>
        {voucher ? <p className="mt-6 border-t border-line pt-5 text-sm text-slate-600">Voucher {voucher.code}: {voucher.percent}% off{voucher.ends ? ` until ${chargeDate(voucher.ends.slice(0, 10))}` : ""}.</p> : (
          <form action={voucherAction} className="mt-6 flex items-center gap-2 border-t border-line pt-5"><input type="hidden" name="plan" value={o.plan.key} /><label htmlFor="code" className="sr-only">Voucher</label><input id="code" name="code" required maxLength={60} autoComplete="off" autoCapitalize="characters" placeholder="Voucher" className={`${inputClass} min-w-0 max-w-56`} /><button className={subtleButtonClass}>Use voucher</button></form>
        )}
      </Card>
    </>
  );
}
