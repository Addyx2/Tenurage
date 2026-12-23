import Link from "next/link";
import { Megaphone, Plus, Users } from "lucide-react";

import { PropertyMedia } from "@/components/media";
import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, EmptyState, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { interestedIn } from "@/lib/listing-applicants";
import { LISTING_TABS, listingGaps, listingTab } from "@/lib/listings";
import { money } from "@/lib/matching";
import { STATUS_TONE, statusLabel } from "@/lib/status";
import { cn } from "@/lib/utils";

import { setPropertyStatusAction } from "../properties/actions";

export const metadata = { title: "Listings" };
export const dynamic = "force-dynamic";

const small = "whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium hover:bg-slate-50";

/** The units being offered out, for sale and to let, and what each advert still lacks. */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ show?: string; market?: string; q?: string }> }) {
  const user = await requireUser();
  const { show, market: only, q: typed } = await searchParams;
  const q = (typed ?? "").trim().slice(0, 80);
  const kind = only === "SALE" || only === "LET" ? only : "";
  const properties = await prisma.property.findMany({
    where: { agencyId: user.agencyId, status: { notIn: ["SOLD", "LET"] }, ...(kind ? { market: kind } : {}), ...(q ? { OR: [{ address: { contains: q, mode: "insensitive" } }, { postcode: { contains: q, mode: "insensitive" } }] } : {}) },
    include: { viewings: { where: { startAt: { gte: new Date() }, status: { in: ["OPEN", "BOOKED"] } }, select: { status: true } }, _count: { select: { enquiries: { where: { status: { not: "DONE" } } } } } },
    orderBy: { updatedAt: "desc" },
  });
  const tab = LISTING_TABS.find((t) => t.key === show)?.key ?? "market";
  const by = (key: string) => properties.filter((p) => listingTab(p.status) === key);
  const market = by("market");
  const incomplete = market.filter((p) => listingGaps(p).length).length;
  // The ones that need something first.
  const shown = tab === "market" ? [...market].sort((a, b) => listingGaps(b).length - listingGaps(a).length) : by(tab);

  const interested = await interestedIn(user.agencyId, shown.map((p) => p.id));

  const href = (change: { show?: string; market?: string }) => `/listings?${new URLSearchParams(Object.entries({ show: tab === "market" ? "" : tab, market: kind, q, ...change }).filter(([, v]) => v))}`.replace(/\?$/, "");

  return (
    <>
      <PageTitle
        title="Listings."
        subtitle={market.length ? `${market.length} on the market${incomplete ? `, ${incomplete} missing something` : ""}.` : "Nothing on the market."}
        description="The units you're offering out, for sale or to let. Once one is sold or let, it's in Disposition. Tenurage doesn't send listings to Rightmove or Zoopla yet."
        actions={<><Link href="/applicants" className={subtleButtonClass}>All applicants</Link><Link href="/properties/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a property</Link></>}
      />
      <nav aria-label="Listings" className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
        {LISTING_TABS.map((t) => (
          <Link key={t.key} href={href({ show: t.key === "market" ? "" : t.key })} aria-current={tab === t.key ? "page" : undefined} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", tab === t.key ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{t.label} <span className="tabular opacity-60">{by(t.key).length}</span></Link>
        ))}
      </nav>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <nav aria-label="For sale or to let" className="flex gap-4 text-sm">
          {[["", "All"], ["SALE", "For sale"], ["LET", "To let"]].map(([v, l]) => <Link key={v} href={href({ market: v })} aria-current={kind === v ? "page" : undefined} className={kind === v ? "font-medium text-slate-900 underline underline-offset-4" : "text-slate-500 hover:text-slate-900"}>{l}</Link>)}
        </nav>
        <form action="/listings" role="search" className="w-full sm:ml-auto sm:w-64">
          {tab !== "market" ? <input type="hidden" name="show" value={tab} /> : null}
          {kind ? <input type="hidden" name="market" value={kind} /> : null}
          <input type="search" name="q" defaultValue={q} aria-label="Search listings" placeholder="Address or postcode" className={`${inputClass} py-2`} />
        </form>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={Megaphone} title={q ? `Nothing matches “${q}”` : tab === "market" ? "Nothing on the market" : "Nothing here"} description={tab === "market" ? "Add a property, or put one back on the market." : undefined} action={tab === "market" ? <Link href="/properties/new" className={buttonClass}>Add a property</Link> : undefined} />
      ) : (
        <ul className="space-y-3">
          {shown.map((p) => {
            const gaps = listingGaps(p);
            const booked = p.viewings.filter((v) => v.status === "BOOKED").length;
            const open = p.viewings.length - booked;
            const people = interested.get(p.id)!;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-4 rounded-card border border-line bg-white p-3 md:flex-nowrap md:p-4">
                <PropertyMedia property={p} video={false} label={false} className="aspect-[4/3] w-24 shrink-0 rounded-xl md:w-36" />
                <div className="min-w-0 flex-1">
                  <Link href={`/properties/${p.id}`} className="block truncate text-[15px] font-medium hover:underline md:text-base">{street(p.address)}</Link>
                  <p className="text-sm text-slate-500">{p.postcode} · {p.bedrooms} bed {p.kind}</p>
                  <p className="tabular mt-0.5 text-sm font-semibold">{money(p.price, p.market)} <span className="font-normal text-slate-500">{p.market === "SALE" ? "for sale" : "to let"}</span></p>
                </div>
                <div className="w-full text-sm md:w-64">
                  {tab === "market" ? (
                    <>
                      {gaps.length ? <ul className="flex flex-wrap gap-1.5">{gaps.map((g) => <li key={g.label}><Link href={`/properties/${p.id}${g.at}`}><Badge tone="amber" className="hover:ring-amber-600/50">{g.label}</Badge></Link></li>)}</ul> : <Badge tone="green">Complete</Badge>}
                      <p className="tabular mt-2 text-xs text-slate-500">{booked} booked · {open} open slot{open === 1 ? "" : "s"}{p._count.enquiries ? ` · ${p._count.enquiries} open enquir${p._count.enquiries === 1 ? "y" : "ies"}` : ""}</p>
                    </>
                  ) : <Badge tone={STATUS_TONE[p.status] ?? "slate"}>{statusLabel(p.status)}</Badge>}
                </div>
                <Link href={`/listings/${p.id}/applicants`} className={`${small} inline-flex shrink-0 items-center gap-1.5`}><Users className="h-4 w-4" aria-hidden="true" /> <span><span className="tabular">{people.length}</span> applicant{people.length === 1 ? "" : "s"}</span></Link>
                <form action={setPropertyStatusAction} className="shrink-0">
                  <input type="hidden" name="propertyId" value={p.id} />
                  {tab === "market" ? <button name="status" value="WITHDRAWN" className={small}>Take off the market</button> : <button name="status" value="AVAILABLE" className={small}>Put back on the market</button>}
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
