import Link from "next/link";
import { Box, FileText, Home, Scale, UserRound } from "lucide-react";

import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState } from "@/components/ui";
import { PageTitle } from "@/components/PageTitle";
import { dayLabel } from "@/lib/compliance";
import type { RecordDate } from "@/lib/disposition/records";
import { linkedTo, madeRecords, unrecorded, type Linked, type LinkedItem, type MadeRecord } from "@/lib/disposition/records-store";
import { money } from "@/lib/matching";
import { cn } from "@/lib/utils";

export const RECORDS = {
  SALE: { path: "/disposition/sales", title: "Sales", description: "Every sale made, with its dates, paperwork and agreement.", none: "No sales yet", one: "sale", many: "sales" },
  LET: { path: "/disposition/lettings", title: "Lettings", description: "Every letting made, with its dates, paperwork, walkthroughs and agreements.", none: "No lettings yet", one: "letting", many: "lettings" },
} as const;

/** Disposition's pages, for phones: wide screens have them in the sidebar. */
export function DispositionTabs({ here }: { here: string }) {
  return (
    <nav aria-label="Disposition" className="mb-5 flex gap-5 border-b border-slate-200 text-[15px] lg:hidden">
      {[["/disposition", "Offers"], ["/disposition/sales", "Sales"], ["/disposition/lettings", "Lettings"]].map(([href, label]) => <Link key={href} href={href!} aria-current={href === here ? "page" : undefined} className={cn("-mb-px border-b-2 pb-2.5", href === here ? "border-slate-900 font-medium" : "border-transparent text-slate-500")}>{label}</Link>)}
    </nav>
  );
}

const panel = "rounded-card border border-line bg-white p-5 md:p-7";

export function Dates({ dates }: { dates: RecordDate[] }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:flex sm:flex-wrap sm:gap-x-10">
      {dates.map((d) => <div key={d.label}><dt className="text-slate-500">{d.label}</dt><dd className="tabular font-medium">{dayLabel(d.day)}</dd></div>)}
    </dl>
  );
}

/** A link that may leave Tenurage: those open beside it. */
function To({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return href.startsWith("/") ? <Link href={href} className={className}>{children}</Link> : <a href={href} target="_blank" rel="noreferrer" className={className}>{children}</a>;
}

const chip = "inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-[13px] hover:border-slate-900";
function Chip({ icon: Icon, href, children }: { icon: typeof Home; href: string; children: React.ReactNode }) {
  return <li className="min-w-0"><To href={href} className={chip}><Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" /><span className="truncate">{children}</span></To></li>;
}

/** A few of the docs or walkthroughs, then how many more. */
const FEW = 3;

function RecordCard({ r, linked }: { r: MadeRecord; linked: Linked }) {
  const extra = Math.max(0, linked.docs.length - FEW) + Math.max(0, linked.walkthroughs.length - FEW);
  return (
    <li className="rounded-card border border-line bg-white p-5 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="min-w-0 break-words text-lg font-semibold tracking-[-0.01em]"><Link href={r.href} className="hover:underline">{street(r.property.address)}</Link></h2>
        <span className="tabular font-semibold">{money(r.amount, r.market)}</span>
      </div>
      <p className="mt-0.5 break-words text-sm text-slate-500">{r.market === "SALE" ? "Sold" : "Let"} to {r.who}{linked.owners.length ? <> for {linked.owners.map((o, i) => <span key={o.key}>{i ? ", " : ""}<Link href={o.href} className="underline hover:text-slate-900">{o.label}</Link></span>)}</> : null}</p>
      <Dates dates={r.dates} />
      <ul aria-label="Links" className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
        <Chip icon={Home} href={`/properties/${r.property.id}`}>Property</Chip>
        {linked.tenancy ? <Chip icon={Scale} href={linked.tenancy.href}>Tenancy</Chip> : r.market === "LET" && r.dealId ? <li><Link href={`/legals/new?deal=${r.dealId}`}><Badge tone="amber" className="py-1.5 hover:ring-amber-600/50">Add the tenancy</Badge></Link></li> : null}
        {linked.terms ? <Chip icon={Scale} href={linked.terms.href}>{linked.terms.label}</Chip> : null}
        {linked.walkthroughs.slice(0, FEW).map((w) => <Chip key={w.key} icon={Box} href={w.href}>{w.label}{w.day ? `, ${dayLabel(w.day)}` : ""}</Chip>)}
        {linked.docs.slice(0, FEW).map((d) => <Chip key={d.key} icon={FileText} href={d.href}>{d.label}</Chip>)}
        {extra ? <li className="self-center text-[13px] text-slate-500"><Link href={r.dealId ? r.href : `/docs?property=${r.property.id}`} className="underline hover:text-slate-900">{extra} more</Link></li> : null}
      </ul>
    </li>
  );
}

/** Sales or lettings made, a year at a time. */
export async function RecordsPage({ agencyId, market, year }: { agencyId: string; market: "SALE" | "LET"; year?: string }) {
  const words = RECORDS[market];
  const [all, unknown] = await Promise.all([madeRecords(agencyId, market), unrecorded(agencyId, market)]);
  const years = [...new Set(all.map((r) => r.madeOn.slice(0, 4)))];
  const chosen = years.includes(year ?? "") ? year! : years[0];
  const records = all.filter((r) => r.madeOn.startsWith(chosen ?? ""));
  const linked = await linkedTo(agencyId, records);
  return (
    <>
      <PageTitle title={`${words.title}.`} subtitle={all.length ? `${records.length} ${records.length === 1 ? words.one : words.many} in ${chosen}.` : undefined} description={words.description} />
      <DispositionTabs here={words.path} />
      {years.length > 1 ? (
        <nav aria-label="Year" className="mb-5 flex flex-wrap gap-1.5">
          {years.map((y) => <Link key={y} href={y === years[0] ? words.path : `${words.path}?year=${y}`} aria-current={y === chosen ? "page" : undefined} className={cn("tabular rounded-full px-3.5 py-1.5 text-sm", y === chosen ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{y}</Link>)}
        </nav>
      ) : null}
      {records.length ? <ul className="space-y-4">{records.map((r) => <RecordCard key={r.id} r={r} linked={linked.get(r.id)!} />)}</ul> : <EmptyState icon={market === "SALE" ? Home : UserRound} title={words.none} description={market === "SALE" ? "When an offer completes, the sale is kept here." : "When an offer completes, or a tenancy is added in Legals, the letting is kept here."} action={<Link href="/disposition" className={buttonClass}>Open offers</Link>} />}
      {unknown.length ? (
        <section className={cn(panel, "mt-6")}>
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Marked {market === "SALE" ? "sold" : "let"}, with no record <span className="tabular text-[13px] font-normal text-slate-500">{unknown.length}</span></h2>
          <p className="text-sm text-slate-500">{market === "SALE" ? "Record the offer that was accepted, then complete it on the day it sold." : "Add the tenancy, and it's listed here with its dates."}</p>
          <ul className="mt-2">
            {unknown.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-3 text-sm first:border-t-0">
                <Link href={`/properties/${p.id}`} className="font-medium hover:underline">{street(p.address)} <span className="font-normal text-slate-500">{p.postcode}</span></Link>
                <Link href={market === "SALE" ? `/disposition/new?property=${p.id}` : `/legals/new?property=${p.id}`} className="font-medium underline">{market === "SALE" ? "Record the offer" : "Add the tenancy"}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Group({ title, items, empty, add }: { title: string; items: LinkedItem[]; empty: string; add?: { href: string; label: string } }) {
  return (
    <div className="border-t border-slate-200 py-4 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3"><h3 className="text-sm font-medium text-slate-500">{title}</h3>{add ? <Link href={add.href} className="text-sm font-medium underline">{add.label}</Link> : null}</div>
      {items.length ? <ul className="mt-1">{items.map((i) => <li key={i.key}><To href={i.href} className="group flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 text-[15px]"><span className="min-w-0 break-words font-medium group-hover:underline">{i.label}</span>{i.day ? <span className="tabular text-sm text-slate-500">{dayLabel(i.day)}</span> : null}</To></li>)}</ul> : <p className="mt-1 text-[15px]">{empty}</p>}
    </div>
  );
}

/** Everything that goes with one sale or let. */
export function LinkedPanel({ record: r, linked }: { record: MadeRecord; linked: Linked }) {
  const property = r.property.id;
  const canAddTerms = !linked.terms && !["SOLD", "WITHDRAWN"].includes(r.property.status);
  return (
    <section id="linked" className={panel}>
      <h2 className="text-lg font-semibold tracking-[-0.01em]">What goes with it</h2>
      <div className="mt-1">
        <Group title="Agreements in Legals" items={[linked.tenancy, linked.terms].filter((i): i is LinkedItem => !!i)} empty="None recorded." add={canAddTerms ? { href: `/legals/agreements/new?property=${property}`, label: "Add" } : undefined} />
        <Group title={r.market === "SALE" ? "Seller" : "Landlord"} items={linked.owners} empty="Nobody recorded." add={linked.owners.length ? undefined : { href: `/legals/ownerships/${property}`, label: "Add" }} />
        <Group title="Docs" items={linked.docs} empty="None yet." add={{ href: `/docs?property=${property}`, label: "Open Docs" }} />
        <Group title="Walkthroughs" items={linked.walkthroughs} empty="None recorded." add={{ href: `/walkthroughs/new?property=${property}`, label: "Start one" }} />
      </div>
    </section>
  );
}
