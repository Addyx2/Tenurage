import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { street } from "@/components/PropertyCard";
import { Compare } from "@/components/walkthroughs/Compare";
import { aiAvailable } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { londonDay } from "@/lib/time";
import { openComparison, pairsOf } from "@/lib/walkthroughs/compare";
import { viewRoom } from "@/lib/walkthroughs/view";

import { addChangeAction, deleteChangeAction, pairAction, saveChangeAction, spotAction } from "../../actions";

export const metadata = { title: "Move-in and move-out" };
export const dynamic = "force-dynamic";
// Comparing a room's photos takes the AI a minute or two.
export const maxDuration = 300;

/** A home as it was when the tenants moved in, beside how they left it. */
export default async function ComparePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const c = await openComparison(user.agencyId, id);
  if (!c || !c.after.rooms.length) notFound();
  const pairs = pairsOf(c);
  const rooms = c.after.rooms.flatMap((r) => {
    const pair = pairs.find((p) => p.after === r.id);
    if (!pair) return [];
    const was = c.before.rooms.find((b) => b.id === pair.before);
    const changes = c.changes.filter((x) => x.roomId === r.id);
    return [{
      pair,
      after: viewRoom(r, changes.map((x) => ({ id: x.id, name: x.what, roomId: r.id, photoId: x.afterPhotoId, box: x.afterBox }))),
      before: was ? viewRoom(was, changes.map((x) => ({ id: x.id, name: x.what, roomId: was.id, photoId: x.beforePhotoId, box: x.beforeBox }))) : null,
      changes: changes.map((x) => ({ id: x.id, kind: x.kind, what: x.what, suggested: x.status !== "CONFIRMED", byName: x.byName })),
    }];
  });
  const [was, is] = [c.before, c.after].map((w) => dayLabel(londonDay(w.createdAt))) as [string, string];
  const unseen = c.before.rooms.filter((b) => !pairs.some((p) => p.before === b.id));
  return (
    <div className="pt-4 md:pt-8">
      <Link href={`/walkthroughs/${c.afterId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Move-out check</Link>
      <h1 className="headline text-3xl md:text-[44px]">{street(c.before.property.address)}.<span className="text-slate-400"> Then and now.</span></h1>
      <p className="mb-5 mt-2 text-sm text-slate-500"><Link href={`/walkthroughs/${c.beforeId}`} className="underline hover:text-slate-900">Move-in check, {was}</Link> and <Link href={`/walkthroughs/${c.afterId}`} className="underline hover:text-slate-900">move-out check, {is}</Link>. Both are locked.</p>
      {unseen.length ? <p role="status" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Photographed at move-in but not matched to a room here: {unseen.map((r) => r.name).join(", ")}.</p> : null}
      <Compare rooms={rooms} earlier={c.before.rooms.map((r) => ({ id: r.id, name: r.name }))} titles={[`Moved in, ${was}`, `Moved out, ${is}`]} canSpot={aiAvailable()} actions={{ pair: pairAction.bind(null, id), add: addChangeAction.bind(null, id), save: saveChangeAction.bind(null, id), remove: deleteChangeAction.bind(null, id), spot: spotAction.bind(null, id) }} />
      <p className="mt-4 text-xs text-slate-500">Whether something is fair wear and tear, and what it&apos;s worth, is for people to decide. Swarmp only says what looks different.</p>
    </div>
  );
}
