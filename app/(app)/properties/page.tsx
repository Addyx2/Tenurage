import Link from "next/link";
import { Home, Plus } from "lucide-react";

import { PropertyMedia } from "@/components/media";
import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, EmptyState, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { agreementLabel } from "@/lib/legals/owners";
import { liveOn } from "@/lib/legals/owners-store";
import { homeState, managed } from "@/lib/managed";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

import { setPropertyStatusAction } from "./actions";

export const metadata = { title: "Properties" };
export const dynamic = "force-dynamic";

const small = "relative z-20 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium hover:bg-slate-50";

/** The units the agency looks after: who lives in each, whose it is, and what the agency does there. */
export default async function PropertiesPage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const user = await requireUser();
  const { show, q: typed } = await searchParams;
  const q = (typed ?? "").trim().slice(0, 80);
  const today = londonDay();
  const search = q ? { OR: [{ address: { contains: q, mode: "insensitive" as const } }, { postcode: { contains: q, mode: "insensitive" as const } }, { tenancies: { some: { tenants: { contains: q, mode: "insensitive" as const } } } }] } : {};
  const rows = await prisma.property.findMany({
    where: { agencyId: user.agencyId, AND: [managed(today), search] },
    include: {
      tenancies: { select: { id: true, tenants: true, rent: true, startOn: true, endOn: true } },
      ownership: { select: { owners: { select: { landlord: { select: { name: true } } }, orderBy: { shareBp: "desc" } } } },
      agreements: { where: liveOn(today), select: { kind: true, landlord: { select: { name: true } } }, orderBy: { startOn: "asc" }, take: 1 },
    },
    orderBy: { address: "asc" },
  });
  const homes = rows.map((p) => ({ p, state: homeState({ ...p, tenancies: p.tenancies.map((t) => ({ ...t, startOn: day(t.startOn)!, endOn: day(t.endOn) })) }, today) }));
  const occupied = homes.filter((h) => h.state.let);
  const empty = homes.filter((h) => !h.state.let);
  const shown = show === "let" ? occupied : show === "empty" ? empty : homes;
  const href = (s: string) => `/properties?${new URLSearchParams({ ...(s ? { show: s } : {}), ...(q ? { q } : {}) })}`.replace(/\?$/, "");
  return (
    <>
      <PageTitle
        title="Properties."
        description="The units you manage: who lives there, whose it is, and what you do for them. Units on offer are in Listings."
        subtitle={homes.length ? `${occupied.length} let, ${empty.length} not let.` : undefined}
        actions={<><Link href="/import" className={subtleButtonClass}>Import</Link><Link href="/properties/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a property</Link></>}
      />
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        {([["", "All", homes], ["let", "Let", occupied], ["empty", "Not let", empty]] as const).map(([v, l, of]) => (
          <Link key={v} href={href(v)} aria-current={(show ?? "") === v ? "page" : undefined} className={cn("rounded-full px-3.5 py-1.5 text-sm", (show ?? "") === v ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{l} <span className="tabular opacity-60">{of.length}</span></Link>
        ))}
        <form action="/properties" role="search" className="w-full sm:ml-auto sm:w-64">
          {show ? <input type="hidden" name="show" value={show} /> : null}
          <input type="search" name="q" defaultValue={q} aria-label="Search properties" placeholder="Address, postcode or tenant" className={`${inputClass} py-2`} />
        </form>
      </div>
      {homes.length === 0 && q ? (
        <EmptyState icon={Home} title={`Nothing you manage matches “${q}”`} action={<><Link href={`/listings?${new URLSearchParams({ q })}`} className={buttonClass}>Look in Listings</Link><Link href="/properties" className={subtleButtonClass}>Show all</Link></>} />
      ) : homes.length === 0 ? (
        <EmptyState icon={Home} title="No units to manage yet" description="Add a home to let, import a spreadsheet, or connect Reapit under Integrations. Homes for sale are in Listings." action={<Link href="/properties/new" className={buttonClass}>Add a property</Link>} />
      ) : shown.length === 0 ? (
        <EmptyState icon={Home} title="None" />
      ) : (
        <ul className="space-y-3">
          {shown.map(({ p, state }) => {
            const owners = p.ownership?.owners.map((o) => o.landlord.name).join(", ") || p.agreements[0]?.landlord.name;
            const service = p.agreements[0];
            return (
              <li key={p.id} className="relative flex flex-wrap items-center gap-4 rounded-card border border-line bg-white p-3 transition hover:shadow-card-hover xl:flex-nowrap md:p-4">
                <PropertyMedia property={p} video={false} label={false} className="aspect-[4/3] w-24 shrink-0 rounded-xl md:w-36" />
                <div className="min-w-0 flex-1">
                  <Link href={`/properties/${p.id}`} className="block truncate text-[15px] font-medium after:absolute after:inset-0 after:z-10 md:text-base">{street(p.address)}</Link>
                  <p className="text-sm text-slate-500">{p.postcode} · {p.bedrooms} bed {p.kind}</p>
                  <div className="mt-1.5"><Badge tone={state.tone} className="tabular">{state.label}</Badge></div>
                </div>
                <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-2 text-sm xl:w-[26rem] xl:shrink-0">
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Tenant</dt><dd className="break-words">{state.tenancy ? <Link href={`/legals/${state.tenancy.id}`} className="relative z-20 font-medium hover:underline">{state.tenancy.tenants}</Link> : state.let ? <Link href={`/legals/new?property=${p.id}`} className="relative z-20 font-medium underline">Add the tenancy</Link> : "Nobody"}{state.tenancy ? <span className="tabular block text-slate-500">{money(state.tenancy.rent, "LET")}{state.let ? ` since ${dayLabel(state.tenancy.startOn)}` : ""}</span> : null}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-slate-500">Landlord</dt><dd className="break-words">{owners ? <Link href={`/legals/ownerships/${p.id}`} className="relative z-20 font-medium hover:underline">{owners}</Link> : <Link href={`/legals/ownerships/${p.id}`} className="relative z-20 font-medium underline">Add the landlord</Link>}<span className="block text-slate-500">{service ? agreementLabel(service.kind) : "No agreement recorded"}</span></dd></div>
                </dl>
                <div className="shrink-0 xl:w-36 xl:text-right">
                  {["AVAILABLE", "UNDER_OFFER", "LET_AGREED"].includes(p.status) ? (
                    <Link href={p.status === "AVAILABLE" ? "/listings" : "/listings?show=agreed"} className={small}>In Listings</Link>
                  ) : !state.let && !state.tenancy ? (
                    <form action={setPropertyStatusAction}><input type="hidden" name="propertyId" value={p.id} /><button name="status" value="AVAILABLE" className={small}>Put on the market</button></form>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
