import Link from "next/link";
import { ChevronLeft, ChevronRight, KeyRound } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { landlordRent } from "@/lib/payments/landlords";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

import { h2, panel } from "../parts";

export const metadata = { title: "Landlords' rent" };
export const dynamic = "force-dynamic";

const monthName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
const shift = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** For each landlord, the rent due and in for a month, and what's theirs after the agency's percentage. */
export default async function LandlordRentPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  const now = londonDay().slice(0, 7);
  const asked = (await searchParams).month ?? "";
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) && asked <= now ? asked : now;
  const { landlords, unowned } = await landlordRent(user.agencyId, month);
  const cell = (label: string, value: string, strong = false) => <div><dt className="text-[13px] text-slate-500">{label}</dt><dd className={`tabular ${strong ? "font-semibold" : ""}`}>{value}</dd></div>;
  return (
    <>
      <PageTitle
        title="Landlords."
        subtitle={`${monthName.format(new Date(`${month}-01T00:00:00Z`))}.`}
        description="What came in for each landlord. Tenurage doesn't pay them: make the payment from your own bank."
        actions={<nav aria-label="Month" className="flex gap-2"><Link href={`/payments/landlords?month=${shift(month, -1)}`} aria-label="Month before" className={subtleButtonClass}><ChevronLeft className="h-4 w-4" /></Link>{month < now ? <Link href={`/payments/landlords?month=${shift(month, 1)}`} aria-label="Month after" className={subtleButtonClass}><ChevronRight className="h-4 w-4" /></Link> : null}</nav>}
      />
      {unowned.length ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Nobody is recorded as owning {unowned.slice(0, 3).map((p, i) => <span key={p.id}>{i ? ", " : ""}<Link href={`/legals/ownerships/${p.id}`} className="font-medium underline">{street(p.address)}</Link></span>)}{unowned.length > 3 ? ` and ${unowned.length - 3} more` : ""}, so {unowned.length === 1 ? "its rent isn't" : "their rent isn't"} shown here.</p> : null}
      {landlords.length ? (
        <div className="space-y-4 lg:space-y-6">
          {landlords.map((l) => (
            <section key={l.id} className={panel}>
              <h2 className={h2}><Link href={`/legals/landlords/${l.id}`} className="hover:underline">{l.name}</Link></h2>
              <ul className="mt-1">
                {l.properties.map((p) => (
                  <li key={p.id} className="border-t border-slate-200 py-4 first:border-t-0">
                    <p className="text-[15px] font-medium">{street(p.address)}{p.shareBp < 10_000 ? <span className="font-normal text-slate-500"> · owns {p.shareBp / 100}%</span> : null}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-3 text-[15px] sm:grid-cols-4">
                      {cell("Rent due", poundsLabel(p.duePence))}
                      {cell("Came in", poundsLabel(p.inPence))}
                      {cell(p.feeBp === null ? "Your fee" : `Your fee, ${p.feeBp / 100}%`, p.feeBp === null ? "Not recorded" : poundsLabel(p.feePence))}
                      {cell(p.shareBp < 10_000 ? "Their share" : "Theirs", poundsLabel(p.theirsPence), true)}
                    </dl>
                  </li>
                ))}
              </ul>
              {l.properties.length > 1 ? <p className="tabular border-t border-slate-200 pt-4 text-[15px]">Altogether <span className="font-semibold">{poundsLabel(l.theirsPence)}</span></p> : null}
              {l.withholdTax ? <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">They live abroad and no HMRC approval is recorded, so you may have to take tax off before you pay them. Check with your accountant.</p> : null}
            </section>
          ))}
          <p className="text-sm text-slate-500">Fixed fees, repairs and tax aren&apos;t taken off these figures.</p>
        </div>
      ) : <EmptyState icon={KeyRound} title="No landlords to show" description="Record who owns each let property in Legals, and their rent shows here." />}
    </>
  );
}
