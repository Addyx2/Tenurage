import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { TenurageWordmark } from "@/components/Brand";
import { ASSISTANT } from "@/lib/assistant";
import { legalVisible, salesEmail } from "@/lib/company";
import { CHOICES, freeForNow, payPalEmail, PLANS } from "@/lib/plans/plans";
import { PRICE_LIST } from "@/lib/plans/rates";
import { cn } from "@/lib/utils";

import { PlanCard } from "./PlanCard";

const pence = (pounds: number) => `${Math.round(pounds * 100)}p`;

/** tenurage.com/pricing. Every number comes from lib/plans. */
export function Pricing({ app }: { app: string }) {
  const free = freeForNow();
  const { solo, mega } = PLANS;
  const button = (dark: boolean) => cn("inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-3 text-[15px] font-medium transition", dark ? "bg-slate-900 text-white hover:bg-black" : "border border-slate-200 bg-white text-slate-900 hover:border-slate-300");
  const questions: [string, string][] = [
    ["What are Swarmp credits?", `They pay for work that costs money each time: ${ASSISTANT}'s thinking, texts and calls. Everything else in Tenurage is included, however much you use it. Your credits start again on the 1st of each month.`],
    ["What happens when they run out?", payPalEmail() ? `${ASSISTANT} stops until the 1st, when they start again, or until you move up a plan. You're never charged more than your plan. Admins are told at 80% of your credits, and when they're used up.` : `${free ? `While Tenurage is free, ${ASSISTANT} stops until the next month. Once charging starts, it` : ASSISTANT} carries on, and what it does is added to your meter at the same prices. You choose the most your meter can reach in a month, and ${ASSISTANT} stops there. Your admins are told at 80% of your credits, when they're used up, and if you reach your limit.`],
    ["Can I stay at the plan price every month?", `Yes. ${payPalEmail() ? "Plans are paid by PayPal for now, a month at a time, and nothing is added." : "Set your limit to £0 and nothing goes on the meter."} Your records, viewings and dates all keep working, and people still get their booking confirmations and safety messages.`],
    ["What if I have more than 5 properties?", `Then you need ${mega.name}, with room for ${mega.properties} and ${mega.people} people, and compliance dates kept for every home. Sold and withdrawn properties don't count.`],
    ["Will you contact our landlords?", "No. We never market to landlords, tenants or applicants that an agency has added. They're your clients."],
    ["Can I change plan?", "An admin can, at any time, under Accounts. Moving up starts straight away, and you pay for the days left in the month. Moving down happens on the 1st, once what you have fits inside it. Nothing is deleted."],
  ];
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 bg-white/82 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1360px] items-center gap-6 px-4 py-3.5 md:px-10 md:py-4">
          <Link href="/" aria-label="Tenurage"><TenurageWordmark /></Link>
          <div className="ml-auto flex items-center gap-2">
            <a href={`${app}/login`} className="rounded-full px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900">Sign in</a>
            <a href={`${app}/signup`} className="hidden rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-black sm:inline-flex">Get started</a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-4 md:px-10">
        <section className="pb-10 pt-10 md:pb-12 md:pt-20">
          <p className="mb-4 text-[13px] text-slate-500 md:mb-6">Cornerstone plans</p>
          <h1 className="headline max-w-[1000px] text-[40px] md:text-[72px]">One price a month. <span className="text-slate-400">{ASSISTANT}&apos;s work included.</span></h1>
          <p className="mt-6 max-w-2xl text-[17px] leading-relaxed text-slate-600 md:text-lg">Every plan has the whole of Cornerstone, from the first enquiry to the last rent payment. Pick one by how many homes and people you have.</p>
          {free ? <p role="note" className="mt-8 max-w-2xl rounded-2xl bg-slate-100 px-5 py-4 text-[15px] leading-relaxed text-slate-700"><strong className="font-semibold text-slate-900">Tenurage is free for now.</strong> Choose any plan and pay nothing. Until charging starts, each comes with £{free.credits} of credits a month and {free.storageGb} GB. We&apos;ll give you at least 30 days&apos; notice, and you won&apos;t be charged unless you agree.</p> : null}
        </section>

        <section aria-label="Plans" className="relative -mx-4 overflow-hidden px-4 py-8 md:mx-0 md:rounded-[28px] md:p-8">
          <div className="sky" aria-hidden="true"><i /><i /><i /></div>
          <div className="relative grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {CHOICES.map((p) => (
              <PlanCard key={p.key} plan={p} best={p.key === "mega"} note={p.key === "mega" ? "Our pick for agencies" : undefined}>
                <a href={`${app}/signup?plan=${p.key}`} className={button(p.key === "mega")}>{free ? "Start free" : `Choose ${p.name.replace("Cornerstone ", "")}`} <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
              </PlanCard>
            ))}
            <PlanCard plan={PLANS.enterprise}>
              <a href={`mailto:${salesEmail()}?subject=${encodeURIComponent("Cornerstone Enterprise")}`} className={button(false)}>Email us</a>
            </PlanCard>
          </div>
          {/* Change this, and what the prices include, if the company registers for VAT. */}
          <p className="relative mt-6 text-center text-sm text-slate-600">We aren&apos;t VAT registered, so no VAT is added to these prices.</p>
        </section>

        <section className="grid gap-10 py-16 md:py-24 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className="mb-4 text-sm font-semibold text-slate-500">For agencies</p>
            <h2 className="headline text-[34px] md:text-[52px]">Past {solo.properties} homes, compliance is a job. <span className="text-slate-400">Mega does the remembering.</span></h2>
            <p className="mt-6 text-[17px] leading-relaxed text-slate-600">Gas, electrical, EPC, alarms, licences, deposits, right to rent and notice dates, kept for each home and brought to you before they&apos;re due. At {mega.properties} homes, {mega.name} comes to £{(mega.price! / mega.properties!).toFixed(2)} a home each month.</p>
          </div>
          <div>
            <p className="mb-4 text-sm font-semibold text-slate-500">For landlords</p>
            <h2 className="headline text-[34px] md:text-[52px]">Looking after your own? <span className="text-slate-400">Up to {solo.properties} homes fit in Solo.</span></h2>
            <p className="mt-6 text-[17px] leading-relaxed text-slate-600">See who has paid their rent, get repairs from reported to fixed, and keep every certificate in date. {ASSISTANT} answers enquiries and books viewings while you&apos;re at work.</p>
          </div>
        </section>

        <section className="grid gap-10 border-t border-slate-200 py-16 md:py-24 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className="headline text-[34px] md:text-[52px]">What credits buy. <span className="text-slate-400">Pay only for work done.</span></h2>
            <p className="mt-6 text-[17px] leading-relaxed text-slate-600">What an AI answer takes depends on how much there is to read: a new question is usually under 20p and a follow-up a few pence, and reading a long file is more. Billing shows what your credits went on as you go.</p>
          </div>
          <dl className="divide-y divide-slate-200 border-y border-slate-200">
            {PRICE_LIST.map((p) => (
              <div key={p.what} className="flex items-baseline justify-between gap-6 py-4">
                <dt className="text-[15px] text-slate-900">{p.what}<span className="block text-sm text-slate-500">{p.per}</span></dt>
                <dd className="tabular text-lg font-medium text-slate-900">{pence(p.pounds)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="border-t border-slate-200 py-16 md:py-24">
          <h2 className="headline text-[34px] md:text-[52px]">Questions.</h2>
          <dl className="mt-10 grid gap-x-16 gap-y-9 md:grid-cols-2">
            {questions.map(([q, a]) => <div key={q}><dt className="text-[17px] font-semibold tracking-[-0.01em]">{q}</dt><dd className="mt-1.5 text-[15px] leading-relaxed text-slate-600">{a}</dd></div>)}
          </dl>
        </section>
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 md:px-10">
          <TenurageWordmark />
          <div className="flex flex-wrap gap-5"><Link href="/" className="hover:text-slate-900">Home</Link><Link href="/property-asset-management" className="hover:text-slate-900">Property Asset Management</Link><a href={`${app}/login`} className="hover:text-slate-900">Sign in</a>{legalVisible ? <><a href="/privacy" className="hover:text-slate-900">Privacy</a><a href="/terms" className="hover:text-slate-900">Terms</a></> : null}</div>
          <p className="w-full md:w-auto">&copy; 2026 Aultrum Technologies Ltd.</p>
        </div>
      </footer>
    </div>
  );
}
