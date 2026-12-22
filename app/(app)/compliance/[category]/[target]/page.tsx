import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CATEGORIES, current, dayLabel, isKind, KINDS, REGIONS, STATE_TONE, statusOf } from "@/lib/compliance";
import { fromDb, TRACKED } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

import { removeRecordAction, setRegionAction } from "../../actions";
import { RecordForm } from "./RecordForm";

export const metadata = { title: "Compliance record" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";

/** One property's certificates of one kind (or one of the agency's memberships): add the latest, see the rest. */
export default async function RecordPage({ params, searchParams }: { params: Promise<{ category: string; target: string }>; searchParams: Promise<{ saved?: string; removed?: string; region?: string }> }) {
  const user = await requireUser();
  const { category: slug, target } = await params;
  const { saved, removed, region: regionSet } = await searchParams;
  const category = CATEGORIES.find((c) => c.slug === slug);
  const kind = category?.agency ? (isKind(target) ? target : undefined) : category?.kinds[0];
  if (!category || !kind || !category.kinds.includes(kind)) notFound();
  const property = category.agency ? null : await prisma.property.findFirst({ where: { id: target, agencyId: user.agencyId, ...TRACKED } });
  if (!category.agency && !property) notFound();

  const rows = await prisma.complianceRecord.findMany({ where: { agencyId: user.agencyId, propertyId: property?.id ?? null, kind }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const records = rows.map(fromDb);
  const now = current(records);
  const people = await prisma.user.findMany({ where: { agencyId: user.agencyId, id: { in: records.flatMap((r) => r.createdById ?? []) } }, select: { id: true, firstName: true, lastName: true } });
  const today = londonDay();
  const status = statusOf(kind, now, property, today);
  const info = KINDS[kind];
  const message = saved ? "Saved." : removed ? "Removed." : regionSet ? "Region saved." : null;
  return (
    <>
      <PageTitle
        title={property ? street(property.address) : info.label}
        subtitle={property ? info.label : undefined}
        actions={<Link href={`/compliance/${slug}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {category.label}</Link>}
      />
      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-3 text-sm text-slate-500">
        <Badge tone={STATE_TONE[status.state]} className="tabular">{status.label}</Badge>
        {property ? <Link href={`/properties/${property.id}`} className="underline hover:text-slate-900">Open the property</Link> : null}
      </div>
      {message ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p> : null}

      <div className="grid items-start gap-4 xl:grid-cols-[1.3fr_1fr] xl:gap-6">
        <div className="space-y-4 xl:space-y-6">
          {kind === "register" && property ? (
            <section className={panel}>
              <h2 className={h2}>Region</h2>
              <p className="mt-1 text-sm text-slate-500">It sets the deadline to register.</p>
              <form action={setRegionAction} className="mt-3 flex flex-wrap items-center gap-3">
                <input type="hidden" name="propertyId" value={property.id} />
                <select name="region" aria-label="Region" required defaultValue={property.region ?? ""} className={`${inputClass} w-auto`}><option value="" disabled>Choose a region</option>{REGIONS.map((r) => <option key={r.slug} value={r.slug}>{r.label}</option>)}</select>
                <button className={subtleButtonClass}>Save region</button>
              </form>
            </section>
          ) : null}
          <section className={panel}>
            <h2 className={`${h2} mb-4`}>{records.length ? "Record a new one" : "Record it"}</h2>
            <RecordForm key={records.length} kind={kind} propertyId={property?.id ?? null} today={today} />
          </section>
        </div>

        <section className={panel}>
          <h2 className={h2}>History</h2>
          {records.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nothing recorded yet.</p> : (
            <ul className="mt-2">
              {[...records].reverse().map((r) => {
                const by = people.find((p) => p.id === r.createdById);
                return (
                  <li key={r.id} className="border-t border-slate-200 py-3.5 text-sm first:border-t-0">
                    <p className="tabular flex flex-wrap items-center gap-2 font-medium">
                      {r.notNeeded ? "Nothing to track" : [r.issuedOn ? dayLabel(r.issuedOn) : null, r.expiresOn ? `${r.issuedOn ? "to" : "Until"} ${dayLabel(r.expiresOn)}` : null].filter(Boolean).join(" ")}
                      {r === now ? <Badge tone="slate">Current</Badge> : null}
                    </p>
                    <p className="break-words text-slate-600">{[r.rating ? `Rated ${r.rating}` : null, r.exemptUntil ? `exempt until ${dayLabel(r.exemptUntil)}` : null, r.reference || null].filter(Boolean).join(" · ")}</p>
                    {r.notes ? <p className="whitespace-pre-wrap break-words text-slate-600">{r.notes}</p> : null}
                    {r.link ? <a href={r.link} target="_blank" rel="noreferrer" className="font-medium underline">Open the document</a> : null}
                    <p className="mt-1 text-xs text-slate-500">Added {dayLabel(londonDay(r.createdAt))}{by ? ` by ${by.firstName} ${by.lastName}` : ""}</p>
                    <details className="mt-1 text-xs text-slate-500">
                      <summary className="w-fit cursor-pointer hover:text-slate-900">Added by mistake?</summary>
                      <form action={removeRecordAction} className="mt-2"><input type="hidden" name="recordId" value={r.id} /><button className={`${subtleButtonClass} py-1.5 text-xs hover:border-red-300 hover:text-red-700`}>Remove this record</button></form>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
