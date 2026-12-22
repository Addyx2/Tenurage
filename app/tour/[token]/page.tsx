import { notFound } from "next/navigation";

import { street } from "@/components/PropertyCard";
import { Viewer } from "@/components/walkthroughs/Viewer";
import { sharedTour } from "@/lib/walkthroughs/store";
import { viewRoom } from "@/lib/walkthroughs/view";

export const metadata = { title: "Tour", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export const dynamic = "force-dynamic";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" });

/** A tour the agency has shared: the rooms, and how to get in touch. */
export default async function TourPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const w = await sharedTour(token);
  if (!w || !w.rooms.length) notFound();
  return (
    <main className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 md:px-6">
        <div><h1 className="text-lg font-semibold tracking-[-0.01em]">{street(w.property.address)}</h1><p className="text-xs text-slate-500">Photographed on {day.format(w.createdAt)}. Things may have changed since.</p></div>
        <p className="text-sm text-slate-600">{w.agency.name}{w.agency.phone ? <>, <a href={`tel:${w.agency.phone.replace(/\s+/g, "")}`} className="font-medium text-slate-900 underline">{w.agency.phone}</a></> : null}</p>
      </header>
      <Viewer rooms={w.rooms.map((r) => viewRoom(r, [], { tour: token }))} label={`Tour of ${w.property.address}`} className="min-h-0 flex-1" />
    </main>
  );
}
