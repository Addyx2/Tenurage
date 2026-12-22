import Link from "next/link";
import { Megaphone, Plus } from "lucide-react";

import { PropertyMedia } from "@/components/media";
import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, EmptyState, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LISTING_TABS, listingGaps, listingTab } from "@/lib/listings";
import { money } from "@/lib/matching";
import { STATUS_TONE, statusLabel } from "@/lib/status";
import { cn } from "@/lib/utils";

import { setPropertyStatusAction } from "../properties/actions";

export const metadata = { title: "Listings" };
export const dynamic = "force-dynamic";

const small = "whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium hover:bg-slate-50";

/** What's on the market, and what each advert still lacks. */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const { show } = await searchParams;
  const properties = await prisma.property.findMany({
    where: { agencyId: user.agencyId },
    include: { viewings: { where: { startAt: { gte: new Date() }, status: { in: ["OPEN", "BOOKED"] } }, select: { status: true } }, _count: { select: { enquiries: { where: { status: { not: "DONE" } } } } } },
    orderBy: { updatedAt: "desc" },
  });
  const tab = LISTING_TABS.find((t) => t.key === show)?.key ?? "market";
  const by = (key: string) => properties.filter((p) => listingTab(p.status) === key);
  const market = by("market");
  const incomplete = market.filter((p) => listingGaps(p).length).length;
  // The ones that need something first.
  const shown = tab === "market" ? [...market].sort((a, b) => listingGaps(b).length - listingGaps(a).length) : by(tab);

  return (
    <>
      <PageTitle
        title="Listings."
        subtitle={market.length ? `${market.length} on the market${incomplete ? `, ${incomplete} missing something` : ""}.` : "Nothing on the market."}
        description="What you're advertising, and what each advert still needs. Tenurage doesn't send listings to Rightmove or Zoopla yet."
        actions={<Link href="/properties/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a property</Link>}
      />
      <nav aria-label="Listings" className="-mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4">
        {LISTING_TABS.map((t) => (
          <Link key={t.key} href={t.key === "market" ? "/listings" : `/listings?show=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", tab === t.key ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{t.label} <span className="tabular opacity-60">{by(t.key).length}</span></Link>
        ))}
      </nav>
      {shown.length === 0 ? (
        <EmptyState icon={Megaphone} title={tab === "market" ? "Nothing on the market" : "Nothing here"} description={tab === "market" ? "Add a property, or put one back on the market." : undefined} action={tab === "market" ? <Link href="/properties/new" className={buttonClass}>Add a property</Link> : undefined} />
      ) : (
        <ul className="space-y-3">
          {shown.map((p) => {
            const gaps = listingGaps(p);
            const booked = p.viewings.filter((v) => v.status === "BOOKED").length;
            const open = p.viewings.length - booked;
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
