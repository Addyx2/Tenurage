import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Box, Check, Download, Plus } from "lucide-react";

import { CoverForm } from "@/components/assets/CoverForm";
import { FromPhotos, LookUp } from "@/components/assets/Swarmp";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { coverStatus, isContents, needs, OWNERS, sums, worthNow, type Found } from "@/lib/assets/rules";
import { plainAsset } from "@/lib/assets/store";
import { waiting } from "@/lib/assets/walkthroughs";
import { SWARMP_OFF } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { filesReady } from "@/lib/files/store";
import { fileSrc } from "@/lib/files/types";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";
import { searchReady } from "@/lib/walkthroughs/prices";
import { ROOM_NAMES } from "@/lib/walkthroughs/rules";

import { bringInAction, confirmAssetsAction, deleteAssetAction, settleFoundAction } from "./actions";

export const metadata = { title: "Assets" };
export const dynamic = "force-dynamic";
// Looking something up takes Swarmp a minute or two.
export const maxDuration = 300;

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const small = "text-xs text-slate-500 hover:text-slate-900";

export default async function AssetsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; done?: string; gone?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error, done, gone } = await searchParams;
  const p = await prisma.property.findFirst({ where: { id, agencyId: user.agencyId }, include: { cover: true, assets: { orderBy: [{ name: "asc" }, { createdAt: "asc" }], include: { seen: { where: { photoId: { not: null } }, orderBy: { createdAt: "desc" }, take: 1, select: { photoId: true } } } } } });
  if (!p) notFound();
  const today = londonDay();
  const all = p.assets.map(plainAsset);
  const here = all.filter((a) => a.status === "HERE");
  const suggested = all.filter((a) => a.status === "SUGGESTED");
  const left = all.filter((a) => a.status === "GONE");
  const found = here.filter((a) => a.found);
  const toBring = await waiting(user.agencyId, id);
  const [total, contents] = [sums(here, today), sums(here.filter(isContents), today)];
  const cover = p.cover;
  const status = cover ? coverStatus(cover.contentsPence, contents, poundsLabel) : null;
  const rooms = [...new Set([...here, ...suggested].map((a) => a.room))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b));
  const canLook = aiAvailable() && searchReady();
  const gaps = here.filter((a) => !a.found && !a.lookedAt && (a.pricePence === null || !a.details)).slice(0, 40);
  const src = (a: (typeof all)[number]) => (a.seen[0]?.photoId ? `/api/walkthroughs/photos/${a.seen[0].photoId}` : a.photoFileId ? fileSrc(a.photoFileId) : null);
  const row = (a: (typeof all)[number]) => {
    const worth = worthNow(a, today);
    const photo = src(a);
    return (
      <li key={a.id} className="flex gap-3 border-t border-slate-200 py-3 first:border-t-0">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl bg-slate-100 object-cover" />
        ) : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400" aria-hidden="true"><Box className="h-5 w-5" strokeWidth={1.6} /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <Link href={`/properties/${id}/assets/${a.id}`} className="break-words text-[15px] font-medium hover:underline">{a.quantity > 1 ? `${a.quantity} × ` : ""}{a.name}</Link>
            <span className="tabular text-sm font-semibold">{a.pricePence !== null ? poundsLabel(a.pricePence * a.quantity) : <span className="font-normal text-slate-500">No price</span>}</span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-slate-500">
            <span className="min-w-0 break-words">{[[a.brand, a.model].filter(Boolean).join(" "), a.condition, a.belongsTo !== "landlord" ? `Belongs to: ${OWNERS[a.belongsTo as keyof typeof OWNERS]?.toLowerCase()}` : ""].filter(Boolean).join(" · ")}</span>
            {worth.pence !== null ? <span className="tabular">{poundsLabel(worth.pence)} now</span> : null}
          </div>
          {needs(a, today).length ? <p className="mt-1.5 flex flex-wrap gap-1.5">{needs(a, today).map((n) => <Badge key={n.label} tone={STATE_TONE[n.state]} className="tabular">{n.label}</Badge>)}</p> : null}
          {a.status === "SUGGESTED" ? (
            <div className="mt-2 flex items-center gap-4 [&>form]:flex">
              <form action={confirmAssetsAction}><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="assetId" value={a.id} /><button className="inline-flex items-center gap-1 text-xs font-medium text-ai-700 hover:underline"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Confirm</button></form>
              <Link href={`/properties/${id}/assets/${a.id}`} className={small}>Edit</Link>
              <form action={deleteAssetAction}><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="assetId" value={a.id} /><button className="text-xs text-slate-500 hover:text-red-600">Remove</button></form>
            </div>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <div className="pt-4 md:pt-8">
      <Link href={`/properties/${id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {street(p.address)}</Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
        <div>
          <h1 className="headline text-3xl md:text-[44px]">Assets.<span className="text-slate-400"> {street(p.address)}.</span></h1>
          <p className="mt-2 text-[15px] text-slate-500">Everything recorded in the property, what it would cost to replace and what it&apos;s worth now.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {here.length ? <a href={`/api/assets/schedule?property=${id}`} className={subtleButtonClass}><Download className="h-4 w-4" aria-hidden="true" /> Schedule (PDF)</a> : null}
          <Link href={`/properties/${id}/assets/new`} className={buttonClass}><Plus className="h-4 w-4" aria-hidden="true" /> Add an asset</Link>
        </div>
      </div>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {done ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{done}</p> : null}

      {here.length ? (
        <dl className="mb-4 grid gap-4 rounded-card border border-line bg-white p-5 sm:grid-cols-3 md:p-7 xl:mb-6">
          <div><dt className="text-sm text-slate-500">To replace, new</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight">{poundsLabel(total.replace)}</dd><dd className="mt-1 text-sm text-slate-500">{poundsLabel(total.checked)} of it checked by Tenurage{total.unpriced ? `. ${total.unpriced} without a price` : ""}</dd></div>
          <div><dt className="text-sm text-slate-500">Worth now</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight">{total.valued ? poundsLabel(total.worth) : "Not known yet"}</dd><dd className="mt-1 text-sm text-slate-500">{total.valued < here.length ? `Counts ${total.valued} of ${here.length}. The rest need a price, a date or how long one lasts` : "From each one's price, age and how long it lasts"}</dd></div>
          <div><dt className="text-sm text-slate-500">Landlord&apos;s contents</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight">{poundsLabel(contents.replace)}</dd><dd className="mt-1 text-sm">{status ? <a href="#insurance"><Badge tone={STATE_TONE[status.state]} className="whitespace-normal">{status.label}</Badge></a> : <a href="#insurance" className="text-slate-500 underline">Add the insurance to compare</a>}</dd></div>
        </dl>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-3 xl:gap-6">
        <div className="space-y-4 xl:col-span-2 xl:space-y-6">
          {suggested.length ? (
            <form action={confirmAssetsAction} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ai-50 px-4 py-3 text-sm text-ai-700">
              <input type="hidden" name="propertyId" value={id} />
              <span>Swarmp named {suggested.length === 1 ? "1 thing" : `${suggested.length} things`} from your photos. Check {suggested.length === 1 ? "it's" : "they're"} right.</span>
              <button className={`${subtleButtonClass} py-1.5`}>Confirm all</button>
            </form>
          ) : null}

          {found.length ? (
            <section id="found" className={panel}>
              <h2 className={h2}>What Swarmp found <span className="tabular text-[13px] font-normal text-slate-500">{found.length}</span></h2>
              <ul className="mt-2">
                {found.map((a) => {
                  const f = a.found as unknown as Found;
                  return (
                    <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 border-t border-slate-200 py-3 text-sm first:border-t-0">
                      <div className="min-w-0 flex-1 basis-60">
                        <Link href={`/properties/${id}/assets/${a.id}`} className="font-medium hover:underline">{a.name}</Link>
                        <p className="break-words text-slate-500">{[[f.brand, f.model].filter(Boolean).join(" "), f.lifeYears && `Lasts ${f.lifeYears} years`].filter(Boolean).join(" · ")}</p>
                        {f.price ? <p className="break-words text-slate-500"><a href={f.price.url} target="_blank" rel="noreferrer" className="underline hover:text-slate-900">{f.price.title}</a>, <span className="tabular font-medium text-slate-900">{poundsLabel(f.price.pence)}</span> at {f.price.shop}</p> : null}
                      </div>
                      <form action={settleFoundAction} className="flex gap-2"><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="assetId" value={a.id} /><input type="hidden" name="from" value="list" /><button name="use" value="yes" className={`${buttonClass} py-1.5`}>Use it</button><button name="use" value="no" className={`${subtleButtonClass} py-1.5`}>Not right</button></form>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {toBring.length ? (
            <section id="walkthroughs" className={panel}>
              <h2 className={h2}>From walkthroughs <span className="tabular text-[13px] font-normal text-slate-500">{toBring.length}</span></h2>
              <p className="mt-1 text-sm text-slate-500">Recorded in a walkthrough, and not in Assets yet. Their photos come with them.</p>
              <form action={bringInAction} className="mt-3">
                <input type="hidden" name="propertyId" value={id} />
                <ul className="max-h-[28rem] overflow-y-auto">
                  {toBring.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-3 border-t border-slate-200 py-2.5 text-sm first:border-t-0">
                      <span className="min-w-0 flex-1 basis-52"><span className="block break-words font-medium">{i.quantity > 1 ? `${i.quantity} × ` : ""}{i.name}</span><span className="tabular block text-slate-500">{i.room.name}. {i.from}</span></span>
                      <select name={`item:${i.id}`} aria-label={`What to do with ${i.name}`} defaultValue={i.like ?? "new"} className={`${inputClass} w-full py-1.5 sm:w-60`}>
                        <option value="new">Add it</option>
                        <option value="skip">Leave it out</option>
                        {here.length ? <optgroup label="It's already here, as">{here.map((a) => <option key={a.id} value={a.id}>{a.name}{a.room ? `, ${a.room}` : ""}</option>)}</optgroup> : null}
                      </select>
                    </li>
                  ))}
                </ul>
                <button className={`${buttonClass} mt-4`}>Bring {toBring.length === 1 ? "it" : "them"} in</button>
              </form>
            </section>
          ) : null}

          {rooms.length ? (
            <section id="list" className={panel}>
              {rooms.map((r) => {
                const inRoom = [...suggested, ...here].filter((a) => a.room === r);
                return (
                  <div key={r} className="mt-6 first:mt-0">
                    <h2 className="text-[15px] font-semibold">{r || "No room given"} <span className="tabular text-[13px] font-normal text-slate-500">{inRoom.length}</span></h2>
                    <ul className="mt-1">{inRoom.map(row)}</ul>
                  </div>
                );
              })}
            </section>
          ) : <EmptyState icon={Box} title="Nothing recorded here yet" description="Add things yourself, upload photos for Swarmp to name, or bring them in from a walkthrough. You can start with only the boiler." action={<Link href={`/properties/${id}/assets/new`} className={buttonClass}>Add an asset</Link>} />}

          {left.length ? (
            <details open={gone === "1"} className="px-1 text-sm">
              <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">No longer here <span className="tabular">{left.length}</span></summary>
              <ul className={`${panel} mt-3`}>{left.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 border-t border-slate-200 py-2.5 first:border-t-0"><Link href={`/properties/${id}/assets/${a.id}`} className="font-medium hover:underline">{a.name}</Link><span className="tabular text-slate-500">Gone {dayLabel(a.goneOn!)}</span></li>)}</ul>
            </details>
          ) : null}
        </div>

        <div className="space-y-4 xl:space-y-6">
          <section id="fill" className={panel}>
            <h2 className={h2}>Let Swarmp fill it in</h2>
            <p className="mt-1 text-sm text-slate-500">Upload photos of rooms or labels and Swarmp names what it sees. You confirm each one.</p>
            <div className="mt-3">{aiAvailable() && filesReady() ? <FromPhotos propertyId={id} rooms={[...new Set([...rooms.filter(Boolean), ...ROOM_NAMES])]} /> : <p className="text-sm text-slate-500">{aiAvailable() ? "File storage isn't switched on in Tenurage yet." : SWARMP_OFF}</p>}</div>
            {here.length ? (
              <div className="mt-5 border-t border-slate-200 pt-5">
                <p className="text-sm text-slate-500">Swarmp looks up today&apos;s price, what to know about it and how long one lasts, with where each came from. It uses credits.</p>
                <div className="mt-3">{!canLook ? <p className="text-sm text-slate-500">{aiAvailable() ? "Looking things up isn't switched on in Tenurage yet." : SWARMP_OFF}</p> : gaps.length ? <LookUp ids={gaps.map((a) => a.id)} label={gaps.length === 1 ? `Look up ${gaps[0]!.name}`.slice(0, 40) : `Look up ${gaps.length} assets`} /> : <p className="text-sm">Everything has been looked up. You can look one up again from its page.</p>}</div>
              </div>
            ) : null}
          </section>

          <section id="insurance" className={panel}>
            <h2 className={h2}>Insurance</h2>
            {cover ? (
              <dl className="mt-3 space-y-2 text-sm">
                {([["Insurer", [cover.insurer, cover.policyNumber].filter(Boolean).join(", ")], ["Contents sum", cover.contentsPence !== null ? poundsLabel(cover.contentsPence) : ""], ["Contents recorded", poundsLabel(contents.replace)], ["Buildings sum", cover.buildingsPence !== null ? poundsLabel(cover.buildingsPence) : ""], ["Renews", cover.renewsOn ? dayLabel(day(cover.renewsOn)!) : ""]] as const).map(([k, v]) => (v ? <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className="tabular min-w-0 break-words text-right font-medium">{v}</dd></div> : null))}
              </dl>
            ) : <p className="mt-1 text-sm text-slate-500">Copy the sums from the landlord&apos;s policy to see whether they cover what&apos;s here.</p>}
            {status ? <p className="mt-3"><Badge tone={STATE_TONE[status.state]} className="whitespace-normal">{status.label}</Badge></p> : null}
            {cover?.link ? <p className="mt-3 text-sm"><a href={cover.link} target="_blank" rel="noreferrer" className="font-medium underline">The policy</a></p> : null}
            <p className="mt-3 text-xs text-slate-500">Compares the landlord&apos;s things that aren&apos;t fixed to the building, at the price new. The insurer decides what counts as contents. This isn&apos;t insurance advice.</p>
            <details className="mt-4"><summary className={`${subtleButtonClass} w-fit cursor-pointer list-none`}>{cover ? "Change" : "Add the insurance"}</summary><CoverForm propertyId={id} initial={cover ? { insurer: cover.insurer, policyNumber: cover.policyNumber, contents: cover.contentsPence !== null ? String(cover.contentsPence / 100) : "", buildings: cover.buildingsPence !== null ? String(cover.buildingsPence / 100) : "", renewsOn: day(cover.renewsOn) ?? "", link: cover.link ?? "" } : {}} /></details>
          </section>
        </div>
      </div>
    </div>
  );
}
