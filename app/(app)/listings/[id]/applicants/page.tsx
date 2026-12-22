import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus, Users } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Avatar, ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { couldSuit, interestedIn } from "@/lib/listing-applicants";
import { listingTab } from "@/lib/listings";
import { money } from "@/lib/matching";
import { STATUS_TONE, statusLabel } from "@/lib/status";

import { setOnListingAction } from "../../../applicants/actions";
import { Initials } from "../../../applicants/ByListing";

export const metadata = { title: "Applicants for a listing" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-4 md:p-6";

/** One listing's applicants: who's interested and how far along they are, and who else it could suit. */
export default async function ListingApplicantsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const p = await prisma.property.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!p) notFound();
  const [people, active] = await Promise.all([
    interestedIn(user.agencyId, [p.id]).then((m) => m.get(p.id)!),
    prisma.applicant.findMany({ where: { agencyId: user.agencyId, status: "ACTIVE", market: p.market }, orderBy: { firstName: "asc" } }),
  ]);
  const suits = couldSuit(p, active, people);
  const listed = new Set([...people.map((i) => i.applicantId), ...suits.map((a) => a.id)]);
  const others = active.filter((a) => !listed.has(a.id));
  // Sold and let ones keep who was interested, but nobody new goes on.
  const listing = listingTab(p.status) !== null;

  return (
    <>
      <Link href="/listings" className="mt-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 md:mt-8"><ArrowLeft className="h-4 w-4" /> Listings</Link>
      <PageTitle
        title={`${street(p.address)}.`}
        subtitle={people.length ? `${people.length} applicant${people.length === 1 ? "" : "s"}.` : "No applicants yet."}
        description={`${p.postcode} · ${p.bedrooms} bed ${p.kind} · ${money(p.price, p.market)} ${p.market === "SALE" ? "for sale" : "to let"}`}
        actions={
          <>
            {p.status !== "AVAILABLE" ? <Badge tone={STATUS_TONE[p.status] ?? "slate"}>{statusLabel(p.status)}</Badge> : null}
            <Link href={`/properties/${p.id}`} className={subtleButtonClass}>Open the property</Link>
            {listing ? <Link href={`/applicants/new?listing=${p.id}`} className={buttonClass}><Plus className="h-4 w-4" /> Add an applicant</Link> : null}
          </>
        }
      />
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <section aria-label="Interested" className="lg:col-span-2">
          {people.length === 0 ? <EmptyState icon={Users} title="Nobody yet" description="Anyone who enquires about it, books a viewing or makes an offer shows here by themselves." /> : (
            <ul className={`${panel} divide-y divide-slate-200 py-1! md:py-2!`}>
              {people.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 sm:flex-nowrap">
                  <Initials name={i.name} />
                  <div className="min-w-0 flex-1">
                    <Link href={i.href} className="block truncate text-[15px] font-medium hover:underline">{i.name}</Link>
                    <p className="tabular text-sm text-slate-700">{i.how}</p>
                    <p className="tabular text-xs text-slate-500">{i.wants ?? "Not an applicant yet"}</p>
                  </div>
                  <div className="flex w-full shrink-0 items-center gap-2 pl-[54px] sm:w-auto sm:pl-0">
                    {!i.applicantId && i.enquiryId ? <Link href={`/applicants/new?enquiry=${i.enquiryId}`} className={`${subtleButtonClass} py-1.5`}>Make an applicant</Link> : null}
                    {i.applicantId && p.status === "AVAILABLE" ? <Link href={`/properties/${p.id}?applicant=${i.applicantId}#viewings`} className={`${subtleButtonClass} py-1.5`}>Viewings</Link> : null}
                    {i.byHand ? <form action={setOnListingAction}><input type="hidden" name="propertyId" value={p.id} /><input type="hidden" name="applicantId" value={i.applicantId!} /><button aria-label={`Take ${i.name} off this listing`} className={`${subtleButtonClass} py-1.5`}>Take off</button></form> : null}
                    <ContactButtons compact phone={i.phone} name={i.name} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        {listing ? (
          <section aria-label="Could suit" className={panel}>
            <h2 className="flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">Could suit <span className="tabular text-[13px] font-normal text-slate-500">{suits.length}</span></h2>
            <p className="text-sm text-slate-500">Active applicants who match, best first.</p>
            {suits.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nobody else right now.</p> : (
              <ul className="mt-3 space-y-3">
                {suits.slice(0, 12).map((a) => (
                  <li key={a.id} className="flex items-center gap-3">
                    <Avatar first={a.firstName} last={a.lastName} />
                    <span className="min-w-0 flex-1"><Link href={`/applicants/${a.id}`} className="block truncate text-sm font-medium hover:underline">{a.firstName} {a.lastName}</Link><span className="tabular text-xs text-slate-500">up to {money(a.maxPrice, a.market)}</span></span>
                    <form action={setOnListingAction}><input type="hidden" name="propertyId" value={p.id} /><input type="hidden" name="applicantId" value={a.id} /><input type="hidden" name="on" value="yes" /><button aria-label={`Put ${a.firstName} ${a.lastName} on this listing`} className={`${subtleButtonClass} py-1.5`}>Add</button></form>
                  </li>
                ))}
              </ul>
            )}
            {others.length ? (
              <form action={setOnListingAction} className="mt-5 flex gap-2 border-t border-slate-200 pt-4">
                <input type="hidden" name="propertyId" value={p.id} />
                <input type="hidden" name="on" value="yes" />
                <select name="applicantId" required defaultValue="" aria-label="Someone else" className={inputClass}>
                  <option value="" disabled>Someone else</option>
                  {others.map((a) => <option key={a.id} value={a.id}>{a.firstName} {a.lastName}</option>)}
                </select>
                <button className={subtleButtonClass}>Add</button>
              </form>
            ) : null}
          </section>
        ) : null}
      </div>
    </>
  );
}
