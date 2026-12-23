import Link from "next/link";

import { PageTitle } from "@/components/PageTitle";
import { PlanPicker } from "@/components/plans/PlanPicker";
import { buttonClass, Card, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireAdmin } from "@/lib/auth";
import { salesEmail } from "@/lib/company";
import { prisma } from "@/lib/db";
import { canPay, nextBill, paying, voucherOf } from "@/lib/plans/billing";
import { owing, waitingFor } from "@/lib/plans/paypal";
import { chargeDate, CHOICES, freeForNow, meterLimitSet, MOST_METER, payPalEmail, planOf, storageOf } from "@/lib/plans/plans";
import { PRICE_LIST } from "@/lib/plans/rates";
import { creditsRestart, creditsUsed, monthStart, peopleIn, prepaid, propertiesIn, SPENT_ON } from "@/lib/plans/usage";
import { cn } from "@/lib/utils";

import { choosePlanAction, manageAction, payAction, setMeterLimitAction, voucherAction } from "./actions";

export const metadata = { title: "Billing" };
export const dynamic = "force-dynamic";

const GB = 1024 ** 3;
const gbp = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayOf = (d: Date) => chargeDate(d.toISOString().slice(0, 10));
const size = (bytes: number) => (bytes < GB / 10 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / GB).toFixed(1)} GB`);

/** How much of something is used. Without a most, there's no bar to fill. */
function Meter({ label, used, most, share }: { label: string; used: string; most: string; share: number | null }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3 text-sm"><span className="text-slate-600">{label}</span><span className="tabular text-slate-500"><span className="font-medium text-slate-900">{used}</span> of {most}</span></p>
      {share === null ? null : (
        <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(share * 100))} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={cn("h-full rounded-full", share >= 1 ? "bg-red-500" : share >= 0.8 ? "bg-amber-500" : "bg-slate-900")} style={{ width: `${share > 0 ? Math.max(2, Math.min(100, share * 100)) : 0}%` }} />
        </div>
      )}
    </div>
  );
}

/** The agency's plan, what it has used of it, and the meter for what Swarmp does past its credits. */
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireAdmin();
  // A demo has no plan of its own, and what its AI costs comes out of the real agency's credits.
  if (user.agency.demoForId) return <PageTitle title="Billing." description="Not part of the demo. Your own agency's plan and credits are here once you leave it." actions={<Link href="/pricing" className={subtleButtonClass}>Compare plans</Link>} />;
  const { saved, error } = await searchParams;
  const { agencyId } = user;
  const [c, people, properties, files, booked, bill, waiting] = await Promise.all([
    creditsUsed(agencyId),
    peopleIn(agencyId),
    propertiesIn(agencyId),
    prisma.file.aggregate({ where: { agencyId }, _sum: { size: true } }),
    prisma.viewing.count({ where: { agencyId, bookedVia: "linkbot", bookedAt: { gte: monthStart() } } }),
    nextBill(user.agency),
    waitingFor(agencyId),
  ]);
  const plan = planOf(user.agency.plan);
  const free = freeForNow(user.agency);
  const stored = Number(files._sum.size ?? 0);
  const of = (n: number, most: number | null) => (most === null ? null : n / most);
  // What it will be once charging starts, so it can be set before then.
  const limit = meterLimitSet(plan, user.agency.meterLimit);
  const restart = creditsRestart();
  const sales = salesEmail();
  const starts = free && user.agency.freeUntil ? dayOf(user.agency.freeUntil) : null;
  const pays = paying(user.agency);
  const byPayPal = payPalEmail() !== null;
  const ahead = prepaid(user.agency);
  // A smaller plan chosen for the 1st is the one paid for then.
  const owed = byPayPal && !pays ? owing(user.agency, planOf(user.agency.nextPlan ?? user.agency.plan).key) : null;
  const next = user.agency.nextPlan ? planOf(user.agency.nextPlan) : null;
  const short = plan.name.replace("Cornerstone ", "");
  const voucher = voucherOf(user.agency);
  const paid = pays ? `Payment is set up for ${plan.name}. Thank you.` : "Stripe is still confirming your payment. It'll show here in a moment.";
  return (
    <>
      <PageTitle title="Billing." subtitle="Your plan, credits and meter." actions={<Link href="/pricing" className={subtleButtonClass}>Compare plans</Link>} />
      <div className="space-y-6">
        {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        {saved ? <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{saved === "paid" ? paid : saved === "limit" ? "Limit saved." : saved === "voucher" ? "Your voucher is on." : saved === "sent" ? "Thank you. We'll look for your payment and tell you when it's there." : next ? `You'll move to ${next.name} on ${dayOf(user.agency.nextPlanFrom!)}.` : `You're on ${plan.name}.`}</p> : null}
        {free ? <p className="rounded-2xl bg-slate-100 px-5 py-4 text-sm leading-relaxed text-slate-700"><strong className="font-semibold text-slate-900">Tenurage is free for now, so you aren&apos;t being charged.</strong> Until {starts ? starts : "that changes"}, every plan comes with £{free.credits} of Swarmp credits a month and {free.storageGb} GB. {starts ? "After that you need to be paying for a plan to use Swarmp or add anything new. Nothing is charged unless you set up payment." : "You'll have at least 30 days' notice, and nothing is charged unless you agree."}</p> : null}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card className="min-w-0 p-6">
            <h2 className="text-sm font-medium text-slate-500">Your plan</h2>
            <p className="mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{plan.name}</p>
            <p className="text-sm text-slate-500">{plan.price === null ? "As agreed with us" : `£${plan.price} a month${starts ? ` from ${starts}` : free ? " once charging starts" : ""}`}</p>
            {next ? <p className="mt-2 text-sm text-slate-600">Moves to {next.name} on {dayOf(user.agency.nextPlanFrom!)}.</p> : null}
            {plan.price === null ? null : (
              <PlanPicker plans={CHOICES} now={plan.key} next={next?.key ?? null} owed={!pays && !free && !ahead} enterprise={sales} action={choosePlanAction}>
                {(pays || ahead) && !free ? <p className="mt-2 text-xs text-slate-500">You&apos;ll see the price before you move up. Moving down happens on the 1st.</p> : null}
              </PlanPicker>
            )}
            <div className="mt-6 space-y-5">
              <Meter label="People" used={String(people)} most={plan.people === null ? "unlimited" : String(plan.people)} share={of(people, plan.people)} />
              <Meter label="Properties" used={String(properties)} most={plan.properties === null ? "unlimited" : String(plan.properties)} share={of(properties, plan.properties)} />
              <Meter label="Files in Docs" used={size(stored)} most={`${storageOf(plan, free)} GB`} share={stored / (storageOf(plan, free) * GB)} />
            </div>
          </Card>

          <Card className="p-6">
            <h2 className="text-sm font-medium text-slate-500">Swarmp credits this month</h2>
            <p className="tabular mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{gbp(Math.max(0, c.included - c.used))} left</p>
            <p className="text-sm text-slate-500">{c.standing === "none" ? "They start once your plan is paid for." : `They start again on ${restart}.`}</p>
            <div className="mt-6"><Meter label="Credits" used={gbp(Math.min(c.used, c.included))} most={gbp(c.included)} share={c.included ? c.used / c.included : null} /></div>
            {c.by.length ? (
              <table className="mt-6 w-full text-sm">
                <caption className="pb-2 text-left font-medium text-slate-900">What they went on</caption>
                <tbody className="divide-y divide-slate-100 border-t border-slate-100">
                  {c.by.map((b) => <tr key={b.on}><th scope="row" className="py-2 text-left font-normal text-slate-600">{SPENT_ON[b.on]}</th><td className="tabular whitespace-nowrap py-2 text-right text-slate-500">{b.times.toLocaleString("en-GB")} {b.times === 1 ? "time" : "times"}</td><td className="tabular w-24 py-2 text-right font-medium text-slate-900">{gbp(b.pounds)}</td></tr>)}
                </tbody>
              </table>
            ) : <p className="mt-6 text-sm text-slate-500">Nothing yet this month.</p>}
            {booked ? <p className="mt-4 text-sm text-slate-600">{ASSISTANT} has booked {booked} {booked === 1 ? "viewing" : "viewings"} this month.</p> : null}
          </Card>
        </div>

        {plan.price !== null && !pays && (ahead || owed || waiting || (byPayPal && starts)) ? (
          <Card id="paying" className="flex flex-wrap items-center justify-between gap-6 p-6">
            <div>
              <h2 className="text-sm font-medium text-slate-500">Paying</h2>
              <p className="tabular mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{waiting ? `Checking your ${gbp(waiting.pence / 100)}` : ahead ? `Paid until ${dayOf(user.agency.paidUntil!)}` : owed?.kind === "start" ? `${gbp(owed.pence / 100)} to pay` : `Pay nothing until ${starts}`}</p>
              <p className="mt-1 max-w-xl text-sm text-slate-600">{waiting ? "We're looking for it in PayPal, and will tell you when it's there." : owed?.kind === "next" ? `The month after is ${gbp(owed.pence / 100)}, and you can pay for it now.` : owed ? `That's ${owed.plan.name} for ${owed.share < 1 ? "the rest of" : "all of"} this month.` : "You can pay for the next month from a week before."} {byPayPal ? "You pay by PayPal, a month at a time, and nothing is taken by itself." : "After that, you can pay by card here."}</p>
              {voucher && !waiting ? <p className="mt-1 text-sm text-slate-600">Voucher {voucher.code}: {voucher.percent}% off the plan{voucher.ends ? ` until ${dayOf(new Date(voucher.ends))}` : ""}.</p> : null}
            </div>
            {owed && !waiting ? <Link href={`/accounts/billing/pay?plan=${owed.plan.key}`} className={buttonClass}>{owed.pence ? "Pay by PayPal" : `Start ${owed.plan.name.replace("Cornerstone ", "")}`}</Link> : null}
          </Card>
        ) : null}

        {plan.price !== null && (pays || canPay(user.agency)) ? (
          <Card id="paying" className="flex flex-wrap items-center justify-between gap-6 p-6">
            <div>
              <h2 className="text-sm font-medium text-slate-500">Paying</h2>
              {user.agency.payState === "past_due" ? (
                <><p className="mt-1 text-2xl font-medium tracking-[-0.02em] text-red-700">Your last payment didn&apos;t go through</p><p className="mt-1 text-sm text-slate-600">Update your card, or try the payment again.</p></>
              ) : user.agency.payEnds && pays ? (
                <><p className="mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">Your plan stops on {dayOf(user.agency.payEnds)}</p><p className="mt-1 text-sm text-slate-600">You can keep it until then under Card and invoices. Your records stay here either way.</p></>
              ) : bill ? (
                <><p className="tabular mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{gbp(bill.total)} on {dayOf(bill.day)}</p><p className="mt-1 text-sm text-slate-600">{bill.plan.name}, £{bill.plan.price}{bill.off ? `, less ${gbp(bill.off)} from your voucher` : ""}{bill.meter ? `, and ${gbp(bill.meter)} on your meter so far` : ""}. No VAT is added.</p>{voucher ? <p className="mt-1 text-sm text-slate-600">Voucher{voucher.code ? ` ${voucher.code}` : ""}: {voucher.percent ? `${voucher.percent}% off` : `${gbp((voucher.pence ?? 0) / 100)} off`} the plan{voucher.ends ? ` until ${dayOf(new Date(voucher.ends))}` : ""}.</p> : null}</>
              ) : (
                <><p className="mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{starts ? "Pay nothing until " + starts : user.agency.payState === "ended" ? "Your plan has stopped" : "You haven't paid for a plan yet"}</p><p className="mt-1 max-w-xl text-sm text-slate-600">{starts ? `Add a card now and ${plan.name} carries on without a break. If you have a voucher, type it on the next page. You can cancel before then and pay nothing.` : "You'll pay for the rest of this month today, then the full price on the 1st of each month. If you have a voucher, type it on the next page. You can cancel at any time."}</p></>
              )}
            </div>
            {pays ? <form action={manageAction}><button className={user.agency.payState === "past_due" ? buttonClass : subtleButtonClass}>Card and invoices</button></form> : <form action={payAction}><button className={buttonClass}>{starts ? "Add a card" : `Pay for ${short}`}</button></form>}
            {pays && !voucher && !user.agency.payEnds ? (
              <form action={voucherAction} className="flex w-full items-center gap-2 border-t border-line pt-5"><label htmlFor="code" className="sr-only">Voucher</label><input id="code" name="code" required maxLength={60} autoComplete="off" autoCapitalize="characters" placeholder="Voucher" className={`${inputClass} min-w-0 max-w-56`} /><button className={subtleButtonClass}>Use voucher</button></form>
            ) : null}
          </Card>
        ) : null}

        <Card id="meter" className="grid gap-8 p-6 lg:grid-cols-2">
          <div>
            <h2 className="text-sm font-medium text-slate-500">Your meter</h2>
            <p className="tabular mt-1 text-2xl font-medium tracking-[-0.02em] text-slate-900">{gbp(byPayPal ? 0 : c.metered)}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{free || byPayPal ? `The meter is off while ${free ? "Tenurage is free" : "you pay by PayPal"}. When your credits run out, ${ASSISTANT} stops until ${restart}.` : `When your credits run out, ${ASSISTANT} carries on and what it does is added here, to go on your next bill. It stops at your limit.`} Booking confirmations, reminders and safety messages always go out.</p>
            {free || byPayPal ? null : <div className="mt-5"><Meter label="Meter" used={gbp(c.metered)} most={gbp(c.meterLimit)} share={c.meterLimit ? c.metered / c.meterLimit : null} /></div>}
            {byPayPal ? null : <form action={setMeterLimitAction} className="mt-6">
              <label htmlFor="limit" className={labelClass}>The most it can reach in a month, in pounds</label>
              <div className="mt-1 flex gap-2"><input id="limit" name="limit" type="number" inputMode="numeric" min={0} max={MOST_METER} step={1} required defaultValue={limit} className={`${inputClass} max-w-40`} /><button className={buttonClass}>Save</button></div>
              <p className="mt-1.5 text-xs text-slate-500">£0 means you never pay more than your plan.{free ? " It applies once charging starts." : ""} Admins are told at 80% of your credits, when they&apos;re used up, and at your limit.</p>
            </form>}
          </div>
          <div>
            <h3 className="text-sm font-medium text-slate-900">What things cost</h3>
            <dl className="mt-2 divide-y divide-slate-100 border-t border-slate-100 text-sm">
              {PRICE_LIST.map((p) => <div key={p.what} className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-slate-600">{p.what}, <span className="text-slate-500">{p.per}</span></dt><dd className="tabular font-medium text-slate-900">{Math.round(p.pounds * 100)}p</dd></div>)}
              <div className="py-2.5 text-slate-600">Questions, replies and documents cost by how much there is to read and write.</div>
            </dl>
          </div>
        </Card>
      </div>
    </>
  );
}
