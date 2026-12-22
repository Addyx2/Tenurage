import Link from "next/link";

import { PropertyMedia } from "@/components/media";
import { Avatar } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { prisma } from "@/lib/db";
import { interestedIn } from "@/lib/listing-applicants";
import { money } from "@/lib/matching";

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

/** Each published listing with the people interested in it, then everyone who isn't on one. */
export async function ByListing({ agencyId, applicants }: { agencyId: string; applicants: Looking[] }) {
  const listings = await prisma.property.findMany({ where: { agencyId, status: "AVAILABLE" }, orderBy: { updatedAt: "desc" } });
  const interested = await interestedIn(agencyId, listings.map((p) => p.id));
  const on = new Set([...interested.values()].flat().map((i) => i.applicantId));
  const others = applicants.filter((a) => !on.has(a.id));
  // The busiest first.
  const sorted = [...listings].sort((x, y) => interested.get(y.id)!.length - interested.get(x.id)!.length);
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
      {others.length ? (
        <section aria-label="Not on a published listing" className="rounded-card border border-line bg-white p-4 md:p-5">
          <h2 className="text-base font-semibold">Not on a published listing <span className="tabular text-[13px] font-normal text-slate-500">{others.length}</span></h2>
          <p className="text-sm text-slate-500">Still looking, or interested in one that isn&apos;t on the market now.</p>
          <ul className={`mt-3 border-t border-slate-200 pt-2 ${grid}`}>
            {others.map((a) => (
              <li key={a.id} className="min-w-0"><Link href={`/applicants/${a.id}`} className={person}><Avatar first={a.firstName} last={a.lastName} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{a.firstName} {a.lastName}</span><span className="tabular block truncate text-xs text-slate-500">{a.market === "SALE" ? "Buy" : "Rent"} · {a.minBedrooms}+ bed · {money(a.maxPrice, a.market)}</span></span></Link></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
