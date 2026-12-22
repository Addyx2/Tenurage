import Link from "next/link";
import { Box } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { coverStatus, isContents, needs, sums } from "@/lib/assets/rules";
import { plainAsset } from "@/lib/assets/store";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { managed } from "@/lib/managed";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

export const metadata = { title: "Assets" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const SHOWN = 12;

/** What's in every property: what needs seeing to first, then each property's totals. */
export default async function AllAssetsPage({ searchParams }: { searchParams: Promise<{ q?: string; all?: string }> }) {
  const user = await requireUser();
  const { q: typed, all: showAll } = await searchParams;
  const q = (typed ?? "").trim().slice(0, 80);
  const today = londonDay();
  const properties = await prisma.property.findMany({ where: { agencyId: user.agencyId, OR: [managed(today), { assets: { some: { status: { not: "GONE" } } } }] }, include: { cover: true, assets: { where: { status: { not: "GONE" } }, omit: { found: true, details: true } } }, orderBy: { address: "asc" } });
  const homes = properties.map((p) => {
    const here = p.assets.filter((a) => a.status === "HERE").map((a) => plainAsset({ ...a, found: null, details: "" }));
    const contents = sums(here.filter(isContents), today);
    return { p, here, toCheck: p.assets.length - here.length, total: sums(here, today), cover: p.cover ? coverStatus(p.cover.contentsPence, contents, poundsLabel) : null };
  });
  const everything = homes.flatMap(({ p, here }) => here.map((a) => ({ ...a, address: p.address })));
  const total = sums(everything, today);
  const due = everything.flatMap((a) => needs(a, today).map((n) => ({ a, n }))).sort((x, y) => Number(x.n.state !== "overdue") - Number(y.n.state !== "overdue") || (x.n.date ?? "").localeCompare(y.n.date ?? ""));
  const has = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  const hits = q ? everything.filter((a) => [a.name, a.brand, a.model, a.serial, a.address, a.room].some(has)).slice(0, 100) : [];
  const href = (a: { id: string; propertyId: string }) => `/properties/${a.propertyId}/assets/${a.id}`;
  return (
    <>
      <PageTitle title="Assets." subtitle={total.count ? `${total.count} across ${homes.filter((h) => h.here.length).length === 1 ? "1 property" : `${homes.filter((h) => h.here.length).length} properties`}.` : undefined} description="What's in each property, what it would cost to replace and what it's worth now." />
      <form action="/assets" role="search" className="mb-5 w-full sm:w-80"><input type="search" name="q" defaultValue={q} aria-label="Search assets" placeholder="Boiler, make, serial number or address" className={`${inputClass} py-2`} /></form>
      {q ? (
        hits.length ? (
          <section className={panel}>
            <h2 className={h2}>Matching “{q}” <span className="tabular text-[13px] font-normal text-slate-500">{hits.length}</span></h2>
            <ul className="mt-2">{hits.map((a) => <li key={a.id} className="border-t border-slate-200 first:border-t-0"><Link href={href(a)} className="group flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-sm"><span className="min-w-0"><span className="font-medium group-hover:underline">{a.name}</span> <span className="text-slate-500">{[a.brand, a.model].filter(Boolean).join(" ")}</span></span><span className="text-slate-500">{[a.room, street(a.address)].filter(Boolean).join(", ")}</span></Link></li>)}</ul>
          </section>
        ) : <EmptyState icon={Box} title={`Nothing in Assets matches “${q}”`} action={<Link href="/assets" className={subtleButtonClass}>Show all</Link>} />
      ) : homes.length === 0 ? (
        <EmptyState icon={Box} title="No properties yet" description="Assets are kept under each property, so add one first." action={<Link href="/properties/new" className={buttonClass}>Add a property</Link>} />
      ) : (
        <div className="space-y-4 xl:space-y-6">
          {due.length ? (
            <section id="due" className={panel}>
              <h2 className={h2}>Needs seeing to <span className="tabular text-[13px] font-normal text-slate-500">{due.length}</span></h2>
              <ul className="mt-2">{(showAll ? due : due.slice(0, SHOWN)).map(({ a, n }) => <li key={`${a.id}${n.label}`} className="border-t border-slate-200 first:border-t-0"><Link href={href(a)} className="group flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"><span className="min-w-0"><span className="font-medium group-hover:underline">{a.name}</span> <span className="text-slate-500">{street(a.address)}</span></span><Badge tone={STATE_TONE[n.state]} className="tabular">{n.label}</Badge></Link></li>)}</ul>
              {!showAll && due.length > SHOWN ? <Link href="/assets?all=1#due" className="mt-3 inline-block text-sm underline">Show all {due.length}</Link> : null}
            </section>
          ) : null}
          <ul className="space-y-3">
            {homes.map(({ p, here, toCheck, total: t, cover }) => (
              <li key={p.id} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border border-line bg-white p-5 transition hover:shadow-card-hover">
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/properties/${p.id}/assets`} className="block truncate text-[15px] font-medium after:absolute after:inset-0 after:z-10 md:text-base">{street(p.address)}</Link>
                  <p className="tabular text-sm text-slate-500">{here.length ? `${t.count} recorded` : "Nothing recorded yet"}{toCheck ? `, ${toCheck} to check` : ""}</p>
                </div>
                {here.length ? (
                  <dl className="grid w-full grid-cols-2 gap-x-6 gap-y-2 text-sm sm:w-auto sm:grid-cols-[7rem_7rem_19rem]">
                    <div><dt className="text-xs text-slate-500">To replace</dt><dd className="tabular font-medium">{t.replace ? poundsLabel(t.replace) : "No prices yet"}</dd></div>
                    <div><dt className="text-xs text-slate-500">Worth now</dt><dd className="tabular font-medium">{t.valued ? poundsLabel(t.worth) : "Not known"}</dd></div>
                    <div className="col-span-2 sm:col-span-1"><dt className="text-xs text-slate-500">Contents insurance</dt><dd>{cover ? <Badge tone={STATE_TONE[cover.state]} className="mt-0.5 whitespace-normal">{cover.label}</Badge> : <span className="text-slate-500">Not recorded</span>}{p.cover?.renewsOn ? <span className="tabular block text-xs text-slate-500">Renews {dayLabel(p.cover.renewsOn.toISOString().slice(0, 10))}</span> : null}</dd></div>
                  </dl>
                ) : <span className="text-sm font-medium underline">Start its list</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
