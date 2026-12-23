import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Camera, CircleAlert, CircleCheck, CircleHelp, Lock } from "lucide-react";

import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { Viewer } from "@/components/walkthroughs/Viewer";
import { aiAvailable } from "@/lib/ai";
import { notSeenYet, waiting } from "@/lib/assets/walkthroughs";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { filesReady } from "@/lib/files/store";
import { poundsLabel } from "@/lib/pounds";
import { absoluteUrl } from "@/lib/url";
import { earlierRecords } from "@/lib/walkthroughs/compare";
import { area, closed, type Point } from "@/lib/walkthroughs/geometry";
import { searchReady } from "@/lib/walkthroughs/prices";
import { checksOn, kindLabel, totals } from "@/lib/walkthroughs/rules";
import { viewRoom } from "@/lib/walkthroughs/view";

import { compareAction, deleteRoomAction, deleteWalkthroughAction, lockAction, shareAction } from "../actions";
import { Items } from "./Items";
import { SealCheck } from "./SealCheck";
import { SignOffs } from "./SignOffs";

export const metadata = { title: "Walkthrough" };
export const dynamic = "force-dynamic";
// Going through a room's photos takes the AI a minute or two.
export const maxDuration = 300;

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";

export default async function WalkthroughPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const w = await prisma.walkthrough.findFirst({ where: { id, agencyId: user.agencyId }, include: { property: true, items: { orderBy: { createdAt: "asc" } }, rooms: { orderBy: { position: "asc" }, include: { photos: { orderBy: { shot: "asc" } } } } } });
  if (!w) notFound();
  const open = w.status === "OPEN";
  const earlier = w.kind === "move_out" && !open ? await earlierRecords(user.agencyId, w) : [];
  const done = w.rooms.filter((r) => r.doneAt);
  const views = done.map((r) => viewRoom(r, w.items));
  const photos = done.flatMap((r) => r.photos).filter((p) => p.matchedAt);
  const checks = photos.length ? checksOn(photos, w) : [];
  const sums = totals(w.items);
  const doubted = photos.filter((p) => p.doubt);
  const unseen = open && w.kind !== "tour" ? await notSeenYet(user.agencyId, id) : [];
  const toBring = open ? 0 : (await waiting(user.agencyId, w.propertyId)).filter((i) => i.walkthroughId === id).length;
  const src = (photoId: string) => `/api/walkthroughs/photos/${photoId}`;
  const link = w.shareToken ? await absoluteUrl(`/tour/${w.shareToken}`) : null;
  return (
    <div className="pt-4 md:pt-8">
      <Link href="/walkthroughs" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Walkthroughs</Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="headline text-3xl md:text-[44px]">{street(w.property.address)}.<span className="text-slate-400"> {kindLabel(w.kind)}.</span></h1>
          <p className="mt-2 text-sm text-slate-500">{w.byName}, {when.format(w.createdAt)}{w.lockedAt ? `. Locked by ${w.lockedBy}, ${when.format(w.lockedAt)}.` : ""}</p>
        </div>
        {open && done.length ? <Link href={`/walkthroughs/${id}/capture`} className={buttonClass}><Camera className="h-4 w-4" /> Photograph a room</Link> : null}
      </div>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {!filesReady() ? <p role="alert" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Photos can&apos;t be saved yet: file storage isn&apos;t switched on in Tenurage.</p> : null}

      {views.length ? (
        <Viewer rooms={views} label={`${kindLabel(w.kind)} of ${w.property.address}`} className="-mx-4 h-[62dvh] md:mx-0 md:h-[68vh] md:rounded-[28px]" />
      ) : (
        <EmptyState icon={Camera} title="No rooms yet" description="Open this page on your phone, at the property. You'll stand in the middle of each room and turn round while it takes the photos." action={<Link href={`/walkthroughs/${id}/capture`} className={buttonClass}>Photograph a room</Link>} />
      )}

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-3 xl:gap-6">
        <section id="items" className={`${panel} xl:col-span-2`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 className={h2}>What&apos;s here</h2>
            {w.items.length ? <p className="tabular text-sm text-slate-500"><span className="text-lg font-semibold text-slate-900">{poundsLabel(sums.all)}</span> to buy again new, {poundsLabel(sums.checked)} of it checked{sums.unpriced ? `. ${sums.unpriced} without a price` : ""}</p> : null}
          </div>
          {done.length ? (
            <Items
              walkthroughId={id} open={open} canName={aiAvailable()} canSearch={searchReady()} unseen={unseen.map((a) => ({ id: a.id, name: a.name, about: [a.brand, a.model].filter(Boolean).join(" "), room: a.room }))} rooms={done.map((r) => ({ id: r.id, name: r.name }))}
              items={w.items.map((i) => ({ id: i.id, roomId: i.roomId, name: i.name, category: i.category, brand: i.brand, model: i.model, condition: i.condition, quantity: i.quantity, status: i.status, photo: i.photoId ? src(i.photoId) : null, box: i.box as [number, number, number, number] | null, pricePence: i.pricePence, priceSource: i.priceSource, priceUrl: i.priceUrl, priceTitle: i.priceTitle, priceShop: i.priceShop, priceSeen: i.priceCheckedAt && day.format(i.priceCheckedAt), assetHref: i.assetId && `/properties/${w.propertyId}/assets/${i.assetId}` }))}
            />
          ) : <p className="mt-2 text-sm text-slate-500">Items are listed by room, once there&apos;s a room.</p>}
          {toBring ? <p className="mt-5 border-t border-slate-200 pt-4 text-sm"><Link href={`/properties/${w.propertyId}/assets#walkthroughs`} className="font-medium underline">Add {toBring === 1 ? "1 item" : `${toBring} items`} to Assets</Link></p> : null}
          {done.length && open && !aiAvailable() ? <p className="mt-4 text-xs text-slate-500">Once it&apos;s switched on in Tenurage, Swarmp can name what&apos;s in the photos.</p> : null}
          {done.length && !open && !w.items.length ? <p className="mt-2 text-sm text-slate-500">No items were recorded.</p> : null}
        </section>

        <div className="space-y-4 xl:space-y-6">
          {w.rooms.length ? (
            <section id="rooms" className={panel}>
              <h2 className={h2}>Rooms</h2>
              <ul className="mt-2">
                {w.rooms.map((r) => {
                  const corners = r.corners as unknown as Point[];
                  const close = r.photos.filter((p) => p.shot === -1 && p.matchedAt).length;
                  return (
                    <li key={r.id} className="border-t border-slate-200 py-3 text-sm first:border-t-0">
                      <div className="flex items-baseline justify-between gap-3"><span className="font-medium">{r.name}</span>{r.doneAt ? <span className="tabular text-slate-500">{closed(corners) ? `about ${area(corners).toFixed(1)} m²` : "Corners not marked"}</span> : <Badge tone="amber">Not finished</Badge>}</div>
                      {close ? <p className="tabular text-slate-500">{close} close-up{close === 1 ? "" : "s"}</p> : null}
                      {open ? (
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                          {r.doneAt ? <Link href={`/walkthroughs/${id}/rooms/${r.id}`} className="hover:text-slate-900">Corners and doorways</Link> : null}
                          {r.doneAt ? <Link href={`/walkthroughs/${id}/capture?room=${r.id}&closeup=1`} className="hover:text-slate-900">Close-up</Link> : null}
                          <Link href={`/walkthroughs/${id}/capture?room=${r.id}`} className="hover:text-slate-900">Take again</Link>
                          <details className="contents"><summary className="cursor-pointer list-none hover:text-red-600">Delete</summary><form action={deleteRoomAction} className="w-full pt-2"><input type="hidden" name="walkthroughId" value={id} /><input type="hidden" name="roomId" value={r.id} /><button className={`${subtleButtonClass} py-1.5 hover:border-red-300 hover:text-red-700`}>Delete {r.name}, its photos and items</button></form></details>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {checks.length ? (
            <section id="proof" className={panel}>
              <h2 className={h2}>How it was taken</h2>
              <ul className="mt-3 space-y-3">
                <li className="flex gap-2.5 text-sm"><CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /><span><span className="block font-medium">Taken in Tenurage</span><span className="text-slate-500">{photos.length} photos from the camera, in the order Tenurage asked for. There&apos;s no way to upload one.</span></span></li>
                {checks.map((c) => {
                  const Icon = c.ok === null ? CircleHelp : c.ok ? CircleCheck : CircleAlert;
                  return <li key={c.label} className="flex gap-2.5 text-sm"><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${c.ok === null ? "text-slate-400" : c.ok ? "text-emerald-600" : "text-amber-600"}`} aria-hidden="true" /><span><span className="block font-medium">{c.label}{c.ok === null ? ": not known" : c.ok ? "" : ": check"}</span><span className="text-slate-500">{c.detail}</span></span></li>;
                })}
              </ul>
              {doubted.length ? <ul className="mt-3 flex flex-wrap gap-2">{doubted.map((p) => <li key={p.id}><a href={src(p.id)} target="_blank" rel="noreferrer" className="text-sm underline">{p.doubt}</a></li>)}</ul> : null}
              <p className="mt-4 text-xs text-slate-500">Strong evidence, not proof: someone determined could still trick a phone&apos;s browser.</p>
              {!open ? <SealCheck walkthroughId={id} /> : null}
            </section>
          ) : null}

          {open && done.length ? (
            <section id="lock" className={panel}>
              <h2 className={h2}>Lock it</h2>
              <p className="mt-1 text-sm text-slate-500">When everything&apos;s right. After that nobody can change its rooms, items or prices, and you can show it hasn&apos;t been altered.{w.kind === "tour" ? " Then you can share it." : w.kind === "move_in" ? " Then the tenants can sign it." : w.kind === "move_out" ? " Then you can compare it with the move-in check." : ""}</p>
              <details className="mt-3"><summary className={`${buttonClass} w-fit cursor-pointer list-none`}><Lock className="h-4 w-4" aria-hidden="true" /> Lock</summary><form action={lockAction} className="mt-3 rounded-xl bg-slate-50 p-4"><input type="hidden" name="walkthroughId" value={id} /><p className="text-sm">It can&apos;t be unlocked.</p><button className={`${subtleButtonClass} mt-3`}>Lock it for good</button></form></details>
            </section>
          ) : null}

          {w.kind === "move_in" ? (
            <section id="sign" className={panel}><h2 className={h2}>Tenants&apos; sign-off</h2><SignOffs agencyId={user.agencyId} walkthrough={w} /></section>
          ) : null}

          {w.kind === "move_out" ? (
            <section id="compare" className={panel}>
              <h2 className={h2}>Then and now</h2>
              {open ? <p className="mt-1 text-sm text-slate-500">Lock it, then see each room beside how it was when they moved in.</p> : earlier.length ? (
                <form action={compareAction} className="mt-1">
                  <input type="hidden" name="walkthroughId" value={id} />
                  <p className="text-sm text-slate-500">See each room beside how it was when they moved in.</p>
                  {earlier.length > 1 ? <select name="beforeId" aria-label="Which move-in check" className={`mt-3 ${inputClass}`}>{earlier.map((b) => <option key={b.id} value={b.id}>{day.format(b.createdAt)}, {b.byName}</option>)}</select> : null}
                  <button className={`${buttonClass} mt-3`}>Compare with move-in</button>
                </form>
              ) : <p className="mt-1 text-sm text-slate-500">There&apos;s no locked move-in check of this property from before this one, so there&apos;s nothing to compare it with.</p>}
            </section>
          ) : null}

          {!open && w.kind === "tour" ? (
            <section id="share" className={panel}>
              <h2 className={h2}>Share the tour</h2>
              {link ? (
                <>
                  <p className="mt-1 text-sm text-slate-500">Anyone with this link can walk round. They don&apos;t see items, prices or who took it.</p>
                  <input readOnly aria-label="The tour's link" value={link} className={`mt-3 ${inputClass}`} />
                  <div className="mt-3 flex flex-wrap gap-2"><a href={link} target="_blank" rel="noreferrer" className={subtleButtonClass}>Open it</a><form action={shareAction}><input type="hidden" name="walkthroughId" value={id} /><button name="on" value="no" className={subtleButtonClass}>Stop sharing</button></form></div>
                </>
              ) : (
                <>
                  <p className="mt-1 text-sm text-slate-500">Make a link for people who want to look round. If someone lives there, get their agreement first: the photos show their home.</p>
                  <form action={shareAction} className="mt-3"><input type="hidden" name="walkthroughId" value={id} /><button name="on" value="yes" className={buttonClass}>Make a link</button></form>
                </>
              )}
            </section>
          ) : null}

          {open || user.role === "ADMIN" ? (
            <details className="px-1 text-sm">
              <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Delete this walkthrough</summary>
              <form action={deleteWalkthroughAction} className="mt-3"><input type="hidden" name="walkthroughId" value={id} /><p className="text-slate-600">Its photos, rooms and items go for good.{open ? "" : " It's locked, so it may be evidence you need later."}</p><button className={`${subtleButtonClass} mt-3 hover:border-red-300 hover:text-red-700`}>Delete it</button></form>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  );
}
