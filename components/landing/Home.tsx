"use client";

import Image from "next/image";
import { useState } from "react";

import { cn } from "@/lib/utils";

/** An example home. Worth now follows lib/assets/rules.ts, so these agree with what Assets would say. */
const THINGS = [
  { name: "Combi boiler", room: "Kitchen", x: 43.9, y: 10.5, price: "£1,249", now: "£822", status: "Under guarantee", good: true, more: "Fitted four years ago. The guarantee has 10 months left, so ask the maker before you pay for a repair." },
  { name: "Washing machine", room: "Kitchen", x: 43.8, y: 22.1, price: "£350", now: "£227", status: "No recalls found", good: true, more: "Its make is checked against GOV.UK's product recalls every week." },
  { name: "Electric oven", room: "Kitchen", x: 58.4, y: 30.4, price: "£279", now: "£94", status: "Worn door seal", good: false, more: "Eight years old, and one lasts about 12. Its past repairs are kept with it." },
  { name: "Curtains", room: "Living room", x: 8.1, y: 38.2, price: "£190", now: "£133", status: "Landlord's contents", good: true, more: "Counted with the landlord's other things, beside the sum on their insurance." },
  { name: "Bed and mattress", room: "Bedroom", x: 60.5, y: 62.2, price: "£599", now: "£497", status: "Good condition", good: true, more: "Recorded at move-in. At move-out you have both to compare." },
];

/** The home at the top of Property Asset Management: press a thing in it to see what's on record. The picture is drawn, not photographed. */
export function Home({ className }: { className?: string }) {
  const [at, setAt] = useState(0);
  const thing = THINGS[at]!;
  return (
    <div className={className}>
      <div className="relative">
        <Image src="/landing/home.webp" alt="A home seen from above with its roof off: a living room, kitchen, bathroom and bedroom" width={2200} height={1796} priority sizes="(min-width: 1440px) 890px, (min-width: 1280px) 63vw, (min-width: 960px) 860px, 100vw" className="h-auto w-full" />
        {THINGS.map((t, i) => (
          <button key={t.name} type="button" aria-label={`${t.name}, ${t.room}`} aria-pressed={i === at} onClick={() => setAt(i)} style={{ left: `${t.x}%`, top: `${t.y}%` }} className="group absolute hidden h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full md:flex">
            <span className={cn("rounded-full border-[3px] border-white shadow-float transition-all", i === at ? "h-6 w-6 bg-slate-900" : "h-[18px] w-[18px] bg-slate-900/70 group-hover:h-6 group-hover:w-6")} />
          </button>
        ))}
        {/* On a phone the names below do the choosing, and this shows where it is. */}
        <span aria-hidden="true" style={{ left: `${thing.x}%`, top: `${thing.y}%` }} className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-slate-900 shadow-float transition-all duration-300 md:hidden" />
      </div>
      <div role="group" aria-label="Things in this home" className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] md:hidden">
        {THINGS.map((t, i) => <button key={t.name} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={cn("shrink-0 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-medium", i === at ? "bg-slate-900 text-white" : "bg-white text-slate-900")}>{t.name}</button>)}
      </div>
      <div aria-live="polite" className="rounded-[22px] bg-white p-5 shadow-float md:absolute md:bottom-0 md:left-0 md:w-[290px] xl:-left-24">
        <div className="flex items-baseline justify-between gap-3"><p className="text-lg font-semibold tracking-[-0.015em]">{thing.name}</p><p className="shrink-0 text-sm text-slate-500">{thing.room}</p></div>
        <dl className="tabular mt-3 flex gap-8">
          <div><dt className="text-sm text-slate-500">New</dt><dd className="text-xl font-medium">{thing.price}</dd></div>
          <div><dt className="text-sm text-slate-500">Worth now</dt><dd className="text-xl font-medium">{thing.now}</dd></div>
        </dl>
        <p className={cn("mt-4 inline-flex items-center rounded-full px-3 py-1 text-[13px] font-semibold", thing.good ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>{thing.status}</p>
        <p className="mt-2.5 text-[15px] leading-snug text-slate-600 md:min-h-[84px]">{thing.more}</p>
      </div>
    </div>
  );
}
