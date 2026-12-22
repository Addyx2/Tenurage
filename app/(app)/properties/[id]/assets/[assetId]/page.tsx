import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, CircleHelp, ExternalLink } from "lucide-react";

import { AssetForm } from "@/components/assets/AssetForm";
import { AssetPrice, LookUp } from "@/components/assets/Swarmp";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { ageLabel, backing, lasts, needs, OWNERS, worthNow, type Found, type Recall } from "@/lib/assets/rules";
import { plainAsset, priceLabel } from "@/lib/assets/store";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { fileSrc } from "@/lib/files/types";
import { STAGES, stageOf } from "@/lib/maintenance/rules";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";
import { searchReady } from "@/lib/walkthroughs/prices";
import { kindLabel } from "@/lib/walkthroughs/rules";

import { backAction, checkRecallsAction, clearRecallAction, confirmAssetsAction, deleteAssetAction, goneAction, settleFoundAction } from "../actions";

export const metadata = { title: "Asset" };
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const outside = (href: string, label: string) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-words underline hover:text-slate-900">{label} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" /></a>;

export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string; assetId: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id, assetId } = await params;
  const { error } = await searchParams;
  const row = await prisma.asset.findFirst({
    where: { id: assetId, propertyId: id, agencyId: user.agencyId },
    include: { property: { select: { address: true, assets: { select: { room: true }, distinct: ["room"], where: { room: { not: "" } } } } }, notes: { orderBy: { createdAt: "desc" } }, repairs: { orderBy: { createdAt: "desc" } }, seen: { orderBy: { createdAt: "desc" }, include: { room: { select: { name: true } }, walkthrough: { select: { id: true, kind: true, status: true, createdAt: true } } } } },
  });
  if (!row) notFound();
  const a = plainAsset(row);
  const today = londonDay();
  const [life, worth, due] = [lasts(a), worthNow(a, today), a.status === "HERE" ? needs(a, today) : []];
  const found = a.status === "HERE" ? (a.found as unknown as Found | null) : null;
  const recalls = a.recalls as unknown as Recall[];
  const photos = [...row.seen.flatMap((s) => (s.photoId ? [{ src: `/api/walkthroughs/photos/${s.photoId}`, label: `${kindLabel(s.walkthrough.kind)}, ${dayLabel(londonDay(s.walkthrough.createdAt))}` }] : [])), ...(a.photoFileId ? [{ src: fileSrc(a.photoFileId), label: "Uploaded" }] : [])];
  const spent = a.repairs.reduce((t, r) => t + (r.costPence ?? 0), 0);
  const proof = backing({ ...a, seen: row.seen.map((s) => ({ photo: !!s.photoId, locked: s.walkthrough.status === "LOCKED" })) });
  const hidden = <><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="assetId" value={a.id} /></>;
  const facts: [string, React.ReactNode][] = [
    ["Make", a.brand], ["Model", a.model], ["Serial number", a.serial], ["Room", a.room], ["Condition", a.condition], ["How many", a.quantity > 1 ? a.quantity : ""],
    ["Belongs to", OWNERS[a.belongsTo as keyof typeof OWNERS] ?? a.belongsTo], ["Counts as", a.fixed ? "Fixed to the building" : "Contents"],
    ["Bought or fitted", a.boughtOn ? `${dayLabel(a.boughtOn)} (${ageLabel(a.boughtOn, today).toLowerCase()})` : ""], ["Guarantee", a.warrantyUntil ? `${a.warrantyUntil < today ? "Ended" : "Until"} ${dayLabel(a.warrantyUntil)}` : ""], ["Next service", a.serviceDueOn ? dayLabel(a.serviceDueOn) : ""],
    ["Lasts about", life ? <>{life.years} years, from {life.url ? outside(life.url, life.from) : life.from}</> : ""],
  ];
  const canLook = aiAvailable() && (searchReady() || photos.length > 0);
  return (
    <div className="pt-4 md:pt-8">
      <Link href={`/properties/${id}/assets`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Assets at {street(a.property.address)}</Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{a.name}</h1>
          <p className="mt-2 text-[15px] text-slate-500">{[a.brand, a.model].filter(Boolean).join(" ") || "No make or model yet"}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {a.status === "SUGGESTED" ? <Badge tone="blue">Swarmp named this, not confirmed</Badge> : a.status === "GONE" ? <Badge tone="slate" className="tabular">Gone {dayLabel(a.goneOn!)}</Badge> : null}
            {due.map((n) => <Badge key={n.label} tone={STATE_TONE[n.state]} className="tabular">{n.label}</Badge>)}
          </div>
        </div>
        {a.status === "HERE" ? <Link href={`/maintenance/new?property=${id}&asset=${a.id}`} className={buttonClass}>Log a repair</Link> : a.status === "SUGGESTED" ? <form action={confirmAssetsAction}>{hidden}<button className={buttonClass}>Confirm it</button></form> : <form action={backAction}>{hidden}<button className={subtleButtonClass}>It&apos;s back</button></form>}
      </div>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {recalls.length ? (
            <section id="recalls" className={panel}>
              <h2 className={h2}>Safety notices that may be for this</h2>
              <p className="mt-1 text-sm text-slate-500">From GOV.UK, matched on its make and what it is. Open each one and check the model and serial number.</p>
              <ul className="mt-2">{recalls.map((r) => <li key={r.url} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 text-sm first:border-t-0"><span className="min-w-0 flex-1 basis-60">{outside(r.url, r.title)}<span className="tabular block text-slate-500">{r.on ? dayLabel(r.on) : ""}</span></span>{r.cleared ? <span className="text-slate-500">Checked by {r.cleared}</span> : <form action={clearRecallAction}>{hidden}<input type="hidden" name="url" value={r.url} /><button className={`${subtleButtonClass} py-1.5`}>Not this one, or dealt with</button></form>}</li>)}</ul>
            </section>
          ) : null}

          {found ? (
            <section id="found" className={panel}>
              <h2 className={h2}>What Swarmp found</h2>
              <dl className="mt-3 space-y-2 text-sm">
                {([["Make", found.brand], ["Model", found.model], ["Serial number", found.serial], ["Price new", found.price && <><span className="tabular font-medium">{poundsLabel(found.price.pence)}</span> at {found.price.shop}, {outside(found.price.url, found.price.title)}</>], ["Lasts about", found.lifeYears && <>{found.lifeYears} years, from {outside(found.lifeFrom!, new URL(found.lifeFrom!).hostname.replace(/^www\./, ""))}</>], ["Worth knowing", found.details]] as [string, React.ReactNode][]).map(([k, v]) => (v ? <div key={k} className="grid gap-x-4 sm:grid-cols-[9rem_1fr]"><dt className="text-slate-500">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div> : null))}
              </dl>
              {found.sources.length ? <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">Read: {found.sources.map((s) => <span key={s.url} className="min-w-0">{outside(s.url, s.title)}</span>)}</p> : null}
              {found.price && a.priceSource === "receipt" ? <p className="mt-3 text-xs text-slate-500">The price from your receipt stays.</p> : null}
              <form action={settleFoundAction} className="mt-4 flex gap-2">{hidden}<button name="use" value="yes" className={buttonClass}>Use it</button><button name="use" value="no" className={subtleButtonClass}>Not right</button></form>
            </section>
          ) : null}

          <section id="value" className={panel}>
            <h2 className={h2}>What it&apos;s worth</h2>
            <dl className="mt-3 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-sm text-slate-500">{a.quantity > 1 ? `To replace all ${a.quantity}, new` : "To replace, new"}</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight">{a.pricePence !== null ? poundsLabel(a.pricePence * a.quantity) : "No price yet"}</dd>{a.pricePence !== null ? <dd className="mt-1 text-sm text-slate-500">{priceLabel(a)}{a.priceCheckedAt && a.priceUrl ? <>: {outside(a.priceUrl, `${a.priceShop}, ${dayLabel(londonDay(a.priceCheckedAt))}`)}</> : null}</dd> : null}</div>
              <div><dt className="text-sm text-slate-500">Worth now</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight">{worth.pence !== null ? poundsLabel(worth.pence) : "Not known yet"}</dd><dd className="mt-1 text-sm text-slate-500">{worth.pence === null ? `Add ${worth.needs.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : worth.left > 0 ? `${worth.left.toFixed(1)} of ${worth.lasts.years} years left, so that share of its price new.` : `Past the ${worth.lasts.years} years one usually lasts.`}</dd></div>
            </dl>
            {a.status === "GONE" ? null : <AssetPrice canSearch={searchReady()} item={{ id: a.id, name: a.name, brand: a.brand, model: a.model, pricePence: a.pricePence, priceSource: a.priceSource, priceUrl: a.priceUrl }} />}
          </section>

          <section id="details" className={panel}>
            <h2 className={h2}>Details</h2>
            <dl className="mt-3 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">{facts.map(([k, v]) => (v ? <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-slate-500">{k}</dt><dd className="tabular min-w-0 break-words text-right font-medium">{v}</dd></div> : null))}</dl>
            {a.details ? <p className="mt-4 whitespace-pre-line break-words border-t border-slate-200 pt-4 text-[15px]">{a.details}</p> : null}
            {a.link ? <p className="mt-3 text-sm"><a href={a.link} target="_blank" rel="noreferrer" className="font-medium underline">Its paperwork</a></p> : null}
            {a.status === "HERE" && canLook && !found ? <div className="mt-5 border-t border-slate-200 pt-5"><LookUp ids={[a.id]} label={a.lookedAt ? "Look it up again" : "Look it up"} /></div> : null}
            {a.status === "GONE" ? null : <details className="mt-5" open={a.status === "SUGGESTED"}><summary className={`${subtleButtonClass} w-fit cursor-pointer list-none`}>Edit</summary><div className="mt-4"><AssetForm key={a.updatedAt.toISOString()} propertyId={id} assetId={a.id} rooms={a.property.assets.map((x) => x.room)} initial={{ name: a.name, category: a.category, room: a.room, brand: a.brand, model: a.model, serial: a.serial, condition: a.condition, quantity: String(a.quantity), belongsTo: a.belongsTo, boughtOn: a.boughtOn ?? "", warrantyUntil: a.warrantyUntil ?? "", serviceDueOn: a.serviceDueOn ?? "", lifeYears: a.lifeYears ? String(a.lifeYears) : "", fixed: a.fixed ? "yes" : "no", details: a.details, link: a.link ?? "" }} /></div></details>}
          </section>

          <section id="history" className={panel}>
            <h2 className={h2}>History</h2>
            <ul className="mt-2">{a.notes.map((n) => <li key={n.id} className="border-t border-slate-200 py-3 first:border-t-0"><p className="break-words text-[15px]">{n.body}</p><p className="tabular mt-0.5 text-xs text-slate-500">{n.byName}, {when.format(n.createdAt)}</p></li>)}</ul>
          </section>
        </div>

        <div className="space-y-4 lg:space-y-6">
          {photos.length ? (
            <section className={panel}>
              <h2 className={h2}>Photos</h2>
              <ul className="mt-3 grid grid-cols-2 gap-3">{photos.slice(0, 8).map((p) => <li key={p.src}><a href={p.src} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt={`${a.name}, ${p.label.toLowerCase()}`} loading="lazy" className="aspect-square w-full rounded-xl bg-slate-100 object-cover" /></a><p className="tabular mt-1 text-xs text-slate-500">{p.label}</p></li>)}</ul>
            </section>
          ) : null}

          <section id="proof" className={panel}>
            <h2 className={h2}>What backs it up</h2>
            <ul className="mt-3 space-y-3">{proof.map((c) => { const Icon = c.ok ? CircleCheck : CircleHelp; return <li key={c.label} className="flex gap-2.5 text-sm"><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${c.ok ? "text-emerald-600" : "text-slate-400"}`} aria-hidden="true" /><span className="min-w-0"><span className="block font-medium">{c.label}{c.ok ? "" : ": no"}</span><span className="break-words text-slate-500">{c.detail}</span></span></li>; })}</ul>
            {row.seen.length ? <ul className="mt-4 border-t border-slate-200 pt-2">{row.seen.map((s) => <li key={s.id} className="py-2 text-sm"><Link href={`/walkthroughs/${s.walkthrough.id}`} className="font-medium hover:underline">{kindLabel(s.walkthrough.kind)}</Link> <span className="tabular text-slate-500">{dayLabel(londonDay(s.walkthrough.createdAt))}, {s.room.name}{s.walkthrough.status === "LOCKED" ? ", locked" : ""}{s.condition ? `: ${s.condition}` : ""}</span></li>)}</ul> : null}
          </section>

          <section id="repairs" className={panel}>
            <h2 className={h2}>Repairs</h2>
            {a.repairs.length ? <ul className="mt-2">{a.repairs.map((r) => <li key={r.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/maintenance/${r.id}`} className="group flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"><span className="min-w-0 break-words font-medium group-hover:underline">{r.title}</span><span className="tabular text-slate-500">{r.costPence !== null ? poundsLabel(r.costPence) : STAGES[stageOf(r)]}</span></Link></li>)}</ul> : <p className="mt-1 text-sm text-slate-500">None logged.</p>}
            {spent ? <p className="tabular mt-3 text-sm text-slate-500">{poundsLabel(spent)} on repairs so far{a.pricePence !== null ? `. A new one costs ${poundsLabel(a.pricePence)}` : ""}.</p> : null}
          </section>

          {a.brand && a.status === "HERE" && !recalls.length ? <section id="recalls" className={panel}><h2 className={h2}>Recalls</h2><p className="mt-1 text-sm text-slate-500">{a.recallsAt ? `Nothing on GOV.UK matched it when Tenurage looked on ${dayLabel(londonDay(a.recallsAt))}. It looks again every week.` : "Not checked against GOV.UK yet."}</p><form action={checkRecallsAction} className="mt-3">{hidden}<button className={`${subtleButtonClass} py-1.5`}>Check now</button></form></section> : null}

          {a.status === "HERE" ? (
            <details className="px-1 text-sm">
              <summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">It&apos;s not here any more</summary>
              <form action={goneAction} className={`${panel} mt-3 space-y-3`}>{hidden}
                <div><label className={labelClass} htmlFor="on">When it went</label><input id="on" name="on" type="date" max={today} defaultValue={today} className={`mt-1 ${inputClass}`} /></div>
                <div><label className={labelClass} htmlFor="why">What happened</label><input id="why" name="why" required maxLength={300} placeholder="Replaced with a new one" className={`mt-1 ${inputClass}`} /></div>
                <button className={subtleButtonClass}>Mark it as gone</button><p className="text-xs text-slate-500">Its record and history stay.</p>
              </form>
            </details>
          ) : null}
          {a.status === "SUGGESTED" || user.role === "ADMIN" ? <details className="px-1 text-sm"><summary className="w-fit cursor-pointer text-slate-500 hover:text-slate-900">Delete it</summary><form action={deleteAssetAction} className="mt-3">{hidden}<p className="text-slate-600">For mistakes. Its history goes too.</p><button className={`${subtleButtonClass} mt-3 hover:border-red-300 hover:text-red-700`}>Delete</button></form></details> : null}
        </div>
      </div>
    </div>
  );
}
