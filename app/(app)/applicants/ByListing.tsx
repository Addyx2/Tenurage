import Link from "next/link";

import { PropertyMedia } from "@/components/media";
import { Avatar } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, inputClass, subtleButtonClass } from "@/components/ui";
import { prisma } from "@/lib/db";
import { interestedIn } from "@/lib/listing-applicants";
import { money } from "@/lib/matching";
import { STATUS_TONE, statusLabel } from "@/lib/status";

import { setOnListingAction } from "./actions";

interface Looking {
  id: string;
  firstName: string;
  lastName: string;
  market: string;
  minBedrooms: number;
  maxPrice: number;
}

const SHOWN = 6;
const person = "flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50";
const grid = "grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3";

/** Initials from a name kept as one piece. Someone known only by a number or an email has none. */
export function Initials({ name }: { name: string }) {
  const words = /^[+\d]|@/.test(name) ? ["?"] : name.trim().split(/\s+/);
  return <Avatar first={words[0]!} last={words.length > 1 ? words.at(-1)! : ""} />;
}

/** Each listing with the people interested in it: published ones first, then any others with applicants. */
export async function ByListing({ agencyId, applicants }: { agencyId: string; applicants: Looking[] }) {
  const all = await prisma.property.findMany({ where: { agencyId }, orderBy: { updatedAt: "desc" } });
  const interested = await interestedIn(agencyId, all.map((p) => p.id));
  const on = new Set([...interested.values()].flat().map((i) => i.applicantId));
  // Imported without one. Nobody can be added like that by hand.
  const without = applicants.filter((a) => !on.has(a.id));
  const published = all.filter((p) => p.status === "AVAILABLE");
  // The busiest first.
  const busiest = (list: typeof all) => [...list].sort((x, y) => interested.get(y.id)!.length - interested.get(x.id)!.length);
  const sorted = [...busiest(published), ...busiest(all.filter((p) => p.status !== "AVAILABLE" && interested.get(p.id)!.some((i) => i.applicantId)))];
  return (
    <div className="space-y-4">
      {sorted.map((p) => {
        const people = interested.get(p.id)!;
        return (
          <section key={p.id} aria-label={street(p.address)} className="rounded-card border border-line bg-white p-4 md:p-5">
            <div className="flex items-center gap-4">
              <PropertyMedia property={p} video={false} label={false} className="aspect-square w-14 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-semibold"><Link href={`/listings/${p.id}/applicants`} className="hover:underline">{street(p.address)}</Link></h2>
                <p className="tabular text-sm text-slate-500">{money(p.price, p.market)} {p.market === "SALE" ? "for sale" : "to let"} · {p.bedrooms} bed</p>
                {p.status !== "AVAILABLE" ? <Badge tone={STATUS_TONE[p.status] ?? "slate"} className="mt-1">{statusLabel(p.status)}</Badge> : null}
              </div>
              <Link href={`/listings/${p.id}/applicants`} className="tabular shrink-0 text-sm font-medium text-slate-500 hover:text-slate-900">{people.length ? `${people.length} applicant${people.length === 1 ? "" : "s"}` : "Find people"}</Link>
            </div>
            {people.length ? (
              <ul className={`mt-3 border-t border-slate-200 pt-2 ${grid}`}>
                {people.slice(0, SHOWN).map((i) => (
                  <li key={i.key} className="min-w-0"><Link href={i.href} className={person}><Initials name={i.name} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{i.name}</span><span className="tabular block truncate text-xs text-slate-500">{i.how}</span></span></Link></li>
                ))}
              </ul>
            ) : <p className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-500">Nobody yet.</p>}
            {people.length > SHOWN ? <Link href={`/listings/${p.id}/applicants`} className="mt-1 inline-block px-2 text-sm font-medium text-slate-500 hover:text-slate-900">See all {people.length}</Link> : null}
          </section>
        );
      })}
      {without.length ? (
        <section aria-label="Needs a listing" className="rounded-card border border-amber-200 bg-white p-4 md:p-5">
          <h2 className="text-base font-semibold">Needs a listing <span className="tabular text-[13px] font-normal text-slate-500">{without.length}</span></h2>
          <p className="text-sm text-slate-500">They came in without one, from an import or Reapit. Choose the listing they&apos;re interested in.</p>
          <ul className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
            {without.map((a) => {
              const fits = published.filter((p) => p.market === a.market);
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 sm:flex-nowrap">
                  <Link href={`/applicants/${a.id}`} className={`${person} min-w-0 flex-1`}><Avatar first={a.firstName} last={a.lastName} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{a.firstName} {a.lastName}</span><span className="tabular block truncate text-xs text-slate-500">{a.market === "SALE" ? "Buy" : "Rent"} · {a.minBedrooms}+ bed · {money(a.maxPrice, a.market)}</span></span></Link>
                  {fits.length ? (
                    <form action={setOnListingAction} className="flex w-full gap-2 sm:w-80">
                      <input type="hidden" name="applicantId" value={a.id} /><input type="hidden" name="on" value="yes" /><input type="hidden" name="back" value="applicants" />
                      <select name="propertyId" required defaultValue="" aria-label={`Listing for ${a.firstName} ${a.lastName}`} className={inputClass}><option value="" disabled>Choose a listing</option>{fits.map((p) => <option key={p.id} value={p.id}>{street(p.address)}</option>)}</select>
                      <button className={subtleButtonClass}>Add</button>
                    </form>
                  ) : <span className="text-sm text-slate-500">Nothing {a.market === "SALE" ? "for sale" : "to let"} right now</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
