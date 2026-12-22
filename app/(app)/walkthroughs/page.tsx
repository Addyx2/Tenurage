import Link from "next/link";
import { Box, Lock, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { isKind, KINDS, totals } from "@/lib/walkthroughs/rules";

export const metadata = { title: "Walkthroughs" };
export const dynamic = "force-dynamic";

/** Every property that's been walked round, newest first. */
export default async function WalkthroughsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const user = await requireUser();
  const { kind } = await searchParams;
  const only = isKind(kind) ? kind : undefined;
  const [all, counts] = await Promise.all([
    prisma.walkthrough.findMany({
      where: { agencyId: user.agencyId, kind: only },
      include: { property: { select: { address: true, postcode: true } }, items: { select: { quantity: true, pricePence: true, priceSource: true } }, rooms: { where: { doneAt: { not: null } }, orderBy: { position: "asc" }, select: { photos: { where: { matchedAt: { not: null }, shot: 0 }, take: 1, select: { id: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 90,
    }),
    prisma.walkthrough.groupBy({ by: ["kind"], where: { agencyId: user.agencyId }, _count: true }),
  ]);
  const count = (k: string) => counts.find((c) => c.kind === k)?._count ?? 0;
  const total = counts.reduce((t, c) => t + c._count, 0);
  const pill = (on: boolean) => cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600");
  return (
    <>
      <PageTitle title="Walkthroughs." subtitle="Every room, as it was." actions={<Link href="/walkthroughs/new" className={buttonClass}><Plus className="h-4 w-4" /> Start one</Link>} />
      {total ? (
        <nav aria-label="Kind" className="-mx-4 mb-6 flex gap-1.5 overflow-x-auto px-4 pb-1">
          <Link href="/walkthroughs" aria-current={!only ? "page" : undefined} className={pill(!only)}>All <span className="opacity-60">{total}</span></Link>
          {Object.entries(KINDS).map(([k, v]) => <Link key={k} href={`/walkthroughs?kind=${k}`} aria-current={only === k ? "page" : undefined} className={pill(only === k)}>{v.label} <span className="opacity-60">{count(k)}</span></Link>)}
        </nav>
      ) : null}
      {all.length === 0 ? (
        <EmptyState icon={Box} title={only ? `No ${KINDS[only].label.toLowerCase()}s yet` : "No walkthroughs yet"} description="Photograph each room live on your phone. Tenurage turns the photos into rooms you can walk through, and lists what's in them." action={<Link href="/walkthroughs/new" className={buttonClass}>Start one</Link>} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {all.map((w) => {
            const cover = w.rooms[0]?.photos[0]?.id;
            const worth = totals(w.items).all;
            return (
              <li key={w.id} className="relative overflow-hidden rounded-card border border-line bg-white transition hover:shadow-card-hover">
                <div className="flex aspect-[16/10] items-center justify-center bg-slate-100 text-slate-400">
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/walkthroughs/photos/${cover}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : <Box className="h-8 w-8" aria-hidden="true" />}
                </div>
                <div className="p-4">
                  <Link href={`/walkthroughs/${w.id}`} className="text-[15px] font-semibold after:absolute after:inset-0">{street(w.property.address)}</Link>
                  <p className="mt-0.5 text-sm text-slate-500">{isKind(w.kind) ? KINDS[w.kind].label : w.kind}, {dayLabel(londonDay(w.createdAt))}, {w.byName}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                    {w.status === "LOCKED" ? <span className="inline-flex items-center gap-1 text-slate-600"><Lock className="h-3.5 w-3.5" aria-hidden="true" /> Locked</span> : <Badge tone="amber">Not locked</Badge>}
                    <span className="tabular text-slate-500">{w.rooms.length} room{w.rooms.length === 1 ? "" : "s"}{w.items.length ? `, ${w.items.length} item${w.items.length === 1 ? "" : "s"}` : ""}{worth ? `, ${poundsLabel(worth)}` : ""}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
