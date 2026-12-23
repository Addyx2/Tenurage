import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Sparkles, X } from "lucide-react";

import { TenurageWordmark } from "@/components/Brand";
import { Home } from "@/components/landing/Home";
import { ASSISTANT } from "@/lib/assistant";
import { legalVisible } from "@/lib/company";
import { chargeDate, chargeFrom, CHOICES, freeForNow } from "@/lib/plans/plans";
import { cn } from "@/lib/utils";

/** The rest of the office, each in a sentence. */
const OFFICE: [string, string][] = [
  ["Reception", "Every enquiry in one place, sorted by what it's about. Urgent ones go straight to a person."],
  ["Viewings", "Swarmp Push texts applicants who match, a few at a time, and books the first to say yes."],
  ["Listings and offers", "Who's interested in each home, how far along they are, and every offer through to sold or let."],
  ["Compliance", "Gas, electrical, EPC, alarms and licences for rented homes in England, with what's due first."],
  ["Tenancies", "Right to rent, deposits, rent increases and notices, with a warning when a date is too soon."],
  ["Rent", "What each tenancy owes and whether it has come in, from your bank or a statement."],
  ["Landlords", "Who owns each home, in what shares, and the terms and fees you've agreed."],
  ["Docs", "Particulars, confirmations and letters, drafted from what's on file and checked by you."],
];

/** tenurage.com/property-asset-management: the home and what's in it first, then the office that works from it. `app` is where the product lives ("" on the same host). */
export function PropertyAssets({ app }: { app: string }) {
  const signIn = `${app}/login`;
  const signUp = `${app}/signup`;
  const free = freeForNow();
  const starts = free ? chargeFrom() : null;
  const start = free ? "Start free" : "Create your agency";
  const solid = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-slate-900 px-5 py-3 text-[15px] font-medium text-white transition hover:bg-black";
  const outline = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white px-5 py-3 text-[15px] font-medium text-slate-900 transition hover:bg-slate-50";
  const h2 = "headline text-balance text-[36px] md:text-[56px]";
  const body = "text-[17px] leading-relaxed text-slate-600";

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 bg-white/82 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center gap-6 px-4 py-3.5 md:px-8 md:py-4">
          <Link href="/" aria-label="Tenurage"><TenurageWordmark /></Link>
          <nav aria-label="Tenurage" className="hidden gap-1 lg:flex">
            {[["#repairs", "Repairs"], ["#walkthroughs", "Walkthroughs"], ["#assets", "Assets"], ["#swarmp", ASSISTANT], ["/pricing", "Pricing"]].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full px-3.5 py-2 text-sm text-slate-600 transition hover:text-slate-900">{label}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <a href={signIn} className="rounded-full px-3 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 sm:px-4">Sign in</a>
            <a href={signUp} className="whitespace-nowrap rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-black">{start}</a>
          </div>
        </div>
      </header>

      <main>
        {/* The home */}
        <section className="md:px-4">
          <div className="relative mx-auto max-w-[1440px] overflow-hidden px-4 pb-6 pt-10 md:rounded-[28px] md:px-12 md:pb-12 md:pt-16 xl:min-h-[770px] xl:pb-0 xl:pt-20">
            <div className="sky" aria-hidden="true"><i /><i /><i /></div>
            <div className="relative z-10 xl:max-w-[430px]">
              <p className="mb-4 text-[15px] font-semibold text-slate-700">Property Asset Management</p>
              <h1 className="headline text-balance text-[46px] md:text-[72px] xl:text-[80px]">Know every home down to the boiler.</h1>
              <p className="mt-5 max-w-[440px] text-[17px] leading-relaxed text-slate-700 md:mt-6 md:text-lg xl:max-w-[390px]">Tenurage is where UK estate and letting agencies run their homes: what&apos;s in each one, what it&apos;s worth, who lives there and what needs doing.</p>
              <div className="mt-7 flex flex-wrap gap-3">
                <a href={signUp} className={solid}>{start} <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
                <a href="/pricing" className={outline}>See pricing</a>
              </div>
            </div>
            <Home className="relative mt-4 md:mx-auto md:mt-0 md:max-w-[860px] md:pb-28 xl:absolute xl:bottom-6 xl:right-2 xl:w-[63%] xl:max-w-none xl:pb-0" />
          </div>
        </section>

        {/* A repair */}
        <section id="repairs" className="mx-auto grid max-w-[1360px] scroll-mt-20 items-center gap-10 px-4 py-20 md:px-10 md:py-32 lg:grid-cols-2 lg:gap-20">
          <div>
            <h2 className={h2}>The heating&apos;s off. You already know it&apos;s under guarantee.</h2>
            <p className={cn(body, "mt-6 max-w-[540px]")}>Say what broke, and the repair shows its make, serial number, guarantee and past repairs. You can tell the engineer exactly what&apos;s there, and check who should pay before anyone&apos;s sent.</p>
            <p className={cn(body, "mt-4 max-w-[540px]")}>Give it to a contractor, book the visit, and it&apos;s in the calendar. When it&apos;s fixed, that goes on the boiler&apos;s record for next time.</p>
          </div>
          <div className="relative overflow-hidden rounded-[28px] px-4 py-10 md:px-10 md:py-14">
            <div className="sky" aria-hidden="true"><i /><i /><i /></div>
            <div className="relative mx-auto max-w-[440px]">
              <p className="w-fit max-w-[86%] rounded-[20px] rounded-bl-md bg-white px-4 py-3 text-[15px] leading-snug shadow-float">No heating or hot water since last night, please can someone ring me</p>
              <p className="mt-2 pl-1 text-[13px] text-slate-700">Text from the tenant at 3 Ashley Hill</p>
              <div className="mt-6 rounded-[22px] bg-white p-6 shadow-float">
                <p className="text-xl font-semibold tracking-[-0.02em]">No heating or hot water</p>
                <p className="mt-2 flex flex-wrap gap-1.5 text-[13px] font-semibold"><span className="rounded-full bg-red-50 px-2.5 py-1 text-red-800">Emergency</span><span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">Target is tomorrow</span></p>
                <div className="mt-5 border-t border-slate-200 pt-5">
                  <p className="font-semibold">Combi boiler</p>
                  <p className="text-[15px] text-slate-500">Compact 30, serial EH30-114872, Kitchen</p>
                  <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-[15px] leading-snug text-emerald-900">Under guarantee for 10 more months. Try whoever gave it before paying for the repair.</p>
                  <p className="mt-3 text-[15px] text-slate-500">A new one costs £1,249.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Walkthroughs */}
        <section id="walkthroughs" className="scroll-mt-20 bg-slate-100 py-20 md:py-32">
          <div className="mx-auto max-w-[1360px] px-4 md:px-10">
            <div className="grid gap-6 lg:grid-cols-2 lg:gap-20">
              <h2 className={h2}>Turn round once. <br className="hidden sm:block" />The room&apos;s on record.</h2>
              <div className="max-w-[540px]">
                <p className={body}>Stand in the middle of a room and turn. Tenurage takes 30 photos on your phone and joins them into a room you can look round, in about three minutes. There&apos;s no special camera to buy.</p>
                <p className={cn(body, "mt-4")}>The tenant signs the move-in check from their own link. When they leave, both checks open side by side, facing the same way.</p>
              </div>
            </div>
            <div className="mt-10 grid gap-3 md:mt-16 md:grid-cols-2 md:gap-4">
              {[
                { src: "/landing/moved-in.webp", label: "Moved in", alt: "A living room at move-in, with a clean cream rug and a yellow cushion on the sofa", pins: [] as { x: number; y: number }[] },
                { src: "/landing/moved-out.webp", label: "Moved out", alt: "The same room at move-out: there's a dark stain on the rug and the yellow cushion has gone", pins: [{ x: 50.7, y: 80.3 }, { x: 59, y: 37.1 }] },
              ].map((r) => (
                <figure key={r.label} className="relative overflow-hidden rounded-[22px]">
                  <Image src={r.src} alt={r.alt} width={1500} height={1080} sizes="(min-width: 760px) 50vw, 100vw" className="h-auto w-full" />
                  <figcaption className="absolute left-4 top-4 rounded-full bg-white px-3.5 py-1.5 text-sm font-medium">{r.label}</figcaption>
                  {r.pins.map((p) => <span key={p.x} aria-hidden="true" style={{ left: `${p.x}%`, top: `${p.y}%` }} className="absolute h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-float md:h-24 md:w-24" />)}
                </figure>
              ))}
            </div>
            <p className="mt-5 max-w-[640px] text-[15px] leading-relaxed text-slate-600">{ASSISTANT} points out what looks different. Only what a person confirms goes on the record, and what counts as wear and tear stays your call.</p>
          </div>
        </section>

        {/* Assets */}
        <section id="assets" className="mx-auto max-w-[1360px] scroll-mt-20 px-4 py-20 md:px-10 md:py-32">
          <h2 className={cn(h2, "max-w-[900px]")}>What everything cost, and what it&apos;s worth today.</h2>
          <div className="mt-10 grid gap-10 md:mt-14 lg:grid-cols-[1fr_340px] lg:gap-16">
            <div className="overflow-hidden rounded-[22px] border border-slate-200">
              <Image src="/landing/assets-desktop.webp" alt="Assets for 3 Ashley Hill: £3,486.99 to replace new, £2,239.23 worth now, and £458.99 more in the home than the landlord's policy covers" width={2368} height={1540} sizes="(min-width: 1360px) 880px, 90vw" className="hidden h-auto w-full md:block" />
              <Image src="/landing/assets-phone.webp" alt="Assets for 3 Ashley Hill on a phone: £3,486.99 to replace new, £2,239.23 worth now" width={780} height={1280} sizes="100vw" className="h-auto w-full md:hidden" />
            </div>
            <dl className="space-y-8 self-center">
              {[
                ["For deposits", "Worth now is worked out from the price new and how long one lasts, using lifespans from the Tenancy Deposit Scheme's guide."],
                ["For insurance", "See what's in the home beside the sum on the landlord's policy, and download the whole list as a PDF."],
                ["For repairs", "Guarantees, services due and product recalls are kept with the thing itself."],
              ].map(([t, d]) => <div key={t}><dt className="text-lg font-semibold tracking-[-0.015em]">{t}</dt><dd className="mt-1 text-[15px] leading-relaxed text-slate-600">{d}</dd></div>)}
            </dl>
          </div>
        </section>

        {/* Swarmp */}
        <section id="swarmp" className="mx-auto grid max-w-[1360px] scroll-mt-20 items-center gap-10 border-t border-slate-200 px-4 py-20 md:px-10 md:py-32 lg:grid-cols-2 lg:gap-20">
          <div className="relative overflow-hidden rounded-[28px] px-4 py-8 max-lg:order-last md:p-10">
            <div className="sky" aria-hidden="true"><i /><i /><i /></div>
            <div className="relative mx-auto max-w-[480px] rounded-[22px] bg-white p-5 text-[15px] leading-snug shadow-float">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-slate-900 px-4 py-2.5 text-white">Fill the viewings at 14 Cotham Grove</p>
              <div className="mt-4 rounded-2xl border border-ai-200 bg-ai-50 p-4">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ai-700"><Sparkles className="h-4 w-4" aria-hidden="true" /> {ASSISTANT} would like to</p>
                <p className="mt-1.5">Text matched applicants about the 3 open viewings at 14 Cotham Grove.</p>
                <div className="mt-3.5 flex gap-2" aria-hidden="true">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-2 text-sm font-medium text-white"><Check className="h-4 w-4" /> Approve</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium"><X className="h-4 w-4" /> Decline</span>
                </div>
              </div>
              <div className="mt-5 space-y-2 border-t border-slate-200 pt-5">
                <p className="mb-3 text-sm text-slate-500">Texts with Jordan, an applicant</p>
                <p className="w-fit max-w-[88%] rounded-2xl bg-slate-100 px-4 py-2.5">Hi Jordan, a 2-bed flat at 14 Cotham Grove (£1,450 pcm) matches what you&apos;re after. Viewings: Thu 17:30, Thu 17:50, Fri 12:00. Reply YES 4821 and a time.</p>
                <p className="ml-auto w-fit rounded-2xl bg-slate-900 px-4 py-2.5 text-white">YES 4821 Friday</p>
                <p className="w-fit max-w-[88%] rounded-2xl bg-slate-100 px-4 py-2.5">Booked: Fri 12:00 at 14 Cotham Grove. We&apos;ll text a reminder.</p>
              </div>
            </div>
          </div>
          <div>
            <h2 className={h2}>{ASSISTANT} does the legwork. You say yes.</h2>
            <p className={cn(body, "mt-6 max-w-[540px]")}>{ASSISTANT} is the AI on every page. Ask it who&apos;s late with rent, or tell it to fill a viewing, chase a contractor or draft a letter. It shows you each change and waits for your approval.</p>
            <p className={cn(body, "mt-4 max-w-[540px]")}>Want it to go further? Switch on Auto-{ASSISTANT} in Reception and it texts people back and books them in by itself. Offers, complaints and anything legal still come to your team.</p>
          </div>
        </section>

        {/* The office */}
        <section className="mx-auto max-w-[1360px] border-t border-slate-200 px-4 py-20 md:px-10 md:py-32">
          <h2 className={cn(h2, "max-w-[900px]")}>The whole office works from the same homes.</h2>
          <dl className="mt-10 grid gap-x-20 md:mt-14 lg:grid-cols-2">
            {OFFICE.map(([name, what]) => (
              <div key={name} className="grid gap-1 border-t border-slate-200 py-5 sm:grid-cols-[170px_1fr] sm:gap-6">
                <dt className="text-[17px] font-semibold tracking-[-0.01em]">{name}</dt>
                <dd className="text-[15px] leading-relaxed text-slate-600">{what}</dd>
              </div>
            ))}
          </dl>
          <p className={cn(body, "mt-10 max-w-[640px]")}>Already have a list? Bring your properties and applicants in from Reapit or a spreadsheet.</p>
        </section>

        {/* Pricing and the way in */}
        <section className="md:px-4 md:pb-4">
          <div className="relative mx-auto max-w-[1440px] overflow-hidden px-4 py-16 md:rounded-[28px] md:px-12 md:py-24">
            <div className="sky" aria-hidden="true"><i /><i /><i /></div>
            <div className="relative grid gap-10 lg:grid-cols-2 lg:gap-20">
              <div>
                <h2 className="headline text-balance text-[40px] md:text-[64px]">Start with one home.</h2>
                <p className="mt-5 max-w-[480px] text-[17px] leading-relaxed text-slate-700">{free ? starts ? `Tenurage is free until ${chargeDate(starts)}. Choose any plan and pay nothing until then. You won't be charged unless you agree.` : "Tenurage is free for now. Choose any plan and pay nothing. We'll give you at least 30 days' notice before charging starts, and you won't be charged unless you agree." : "Add it, walk round it, and see what's there. You can change plan at any time."}</p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <a href={signUp} className={solid}>{start} <ArrowRight className="h-4 w-4" aria-hidden="true" /></a>
                  <a href="/pricing" className={outline}>Compare plans</a>
                </div>
              </div>
              <ul className="self-center rounded-[22px] bg-white px-6 shadow-float">
                {CHOICES.map((p) => (
                  <li key={p.key} className="flex items-baseline justify-between gap-4 border-t border-slate-200 py-5 first:border-t-0">
                    <span><span className="block text-lg font-semibold tracking-[-0.015em]">{p.name.replace("Cornerstone ", "")}</span><span className="text-[15px] text-slate-600">Up to {p.properties} homes, {p.people === 1 ? "1 person" : `${p.people} people`}</span></span>
                    <span className="tabular shrink-0 text-right"><span className="text-2xl font-medium tracking-[-0.02em]">£{p.price}</span><span className="text-sm text-slate-500"> a month</span></span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 md:px-8">
        <TenurageWordmark />
        <div className="flex flex-wrap gap-5"><Link href="/" className="hover:text-slate-900">Home</Link><a href="/pricing" className="hover:text-slate-900">Pricing</a><a href={signIn} className="hover:text-slate-900">Sign in</a><a href={signUp} className="hover:text-slate-900">Create your agency</a>{legalVisible ? <><a href="/privacy" className="hover:text-slate-900">Privacy</a><a href="/terms" className="hover:text-slate-900">Terms</a></> : null}</div>
        <p className="w-full">The homes, people and prices pictured are examples. &copy; 2026 Aultrum Technologies Ltd.</p>
      </footer>
    </div>
  );
}
