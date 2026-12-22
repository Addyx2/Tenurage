import Link from "next/link";
import { notFound } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CATEGORIES, dayLabel, REGIONS, type State } from "@/lib/compliance";
import { complianceItems, countStates } from "@/lib/compliance-store";
import { cn } from "@/lib/utils";

import { setRegionAction } from "../actions";
import { ItemRow } from "../ItemRow";

export const dynamic = "force-dynamic";

const SHOWN = 200;
const FILTERS: { value: string; label: string; states: State[] }[] = [
  { value: "", label: "All", states: ["overdue", "soon", "missing", "ok", "none"] },
  { value: "due", label: "Due", states: ["overdue", "soon"] },
  { value: "missing", label: "To record", states: ["missing"] },
  { value: "ok", label: "Up to date", states: ["ok", "none"] },
];

type Props = { params: Promise<{ category: string }>; searchParams: Promise<{ show?: string; q?: string; region?: string }> };

export async function generateMetadata({ params }: Pick<Props, "params">) {
  const { category } = await params;
  return { title: CATEGORIES.find((c) => c.slug === category)?.label ?? "Compliance" };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const { category: slug } = await params;
  const { show = "", q = "", region } = await searchParams;
  const category = CATEGORIES.find((c) => c.slug === slug);
  if (!category) notFound();
  const all = (await complianceItems(user.agencyId)).filter((i) => category.kinds.includes(i.kind));
  const { overdue, soon, missing } = countStates(all);
  const filter = FILTERS.find((f) => f.value === show) ?? FILTERS[0]!;
  const words = q.toLowerCase().replace(/\s+/g, "");
  const items = all.filter((i) => filter.states.includes(i.status.state) && (!words || `${i.property?.address ?? ""}${i.property?.postcode ?? ""}`.toLowerCase().replace(/\s+/g, "").includes(words)));
  const link = (value: string) => {
    const s = new URLSearchParams({ ...(value ? { show: value } : {}), ...(q ? { q } : {}) }).toString();
    return `/compliance/${slug}${s ? `?${s}` : ""}`;
  };
  const noRegion = slug === "register" ? all.filter((i) => !i.property?.region).length : 0;
  const subtitle = overdue || soon ? `${overdue} overdue, ${soon} coming up.` : missing ? `${missing} to record.` : all.length ? "Up to date." : undefined;
  return (
    <>
      <PageTitle title={`${category.label}.`} subtitle={subtitle} description={category.about} />

      {slug === "register" ? (
        <section className="mb-5 rounded-card border border-line bg-white p-5 md:p-7">
          {region ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Region set for {region === "1" ? "1 property" : `${Number(region) || 0} properties`}.</p> : null}
          {noRegion ? (
            <form action={setRegionAction} className="mb-5 flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="region" className="block text-sm font-medium text-slate-700">Where {noRegion === 1 ? "is the property" : `are the ${noRegion} properties`} with no region?</label>
                <select id="region" name="region" required defaultValue="" className={`mt-1 ${inputClass}`}><option value="" disabled>Choose a region</option>{REGIONS.map((r) => <option key={r.slug} value={r.slug}>{r.label}</option>)}</select>
              </div>
              <button className={subtleButtonClass}>Set {noRegion === 1 ? "it" : "all of them"}</button>
              <p className="w-full text-xs text-slate-500">If one is somewhere else, open it below and change it there first or afterwards.</p>
            </form>
          ) : null}
          <details>
            <summary className="w-fit cursor-pointer text-sm font-medium text-slate-700 hover:text-slate-900">Dates for each region</summary>
            <ul className="mt-3 text-sm">
              {REGIONS.map((r) => <li key={r.slug} className="tabular flex flex-wrap justify-between gap-x-4 border-t border-slate-200 py-2 first:border-t-0"><span>{r.label}</span><span className="text-slate-500">{dayLabel(r.opens)} to {dayLabel(r.closes)}</span></li>)}
            </ul>
            <p className="mt-2 text-xs text-slate-500"><a href="https://www.gov.uk/guidance/register-your-rental-property-service-guidance-for-landlords" target="_blank" rel="noreferrer" className="underline">From GOV.UK</a>, read on 22 December 2026. Check there before relying on a date.</p>
          </details>
        </section>
      ) : null}

      {!category.agency && all.length ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <Link key={f.value} href={link(f.value)} aria-current={f === filter ? "page" : undefined} className={cn("rounded-full px-3.5 py-1.5 text-sm", f === filter ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{f.label}</Link>
            ))}
          </div>
          <form className="w-full sm:w-64">
            {show ? <input type="hidden" name="show" value={show} /> : null}
            <input name="q" type="search" defaultValue={q} placeholder="Address or postcode" aria-label="Find a property" className={inputClass} />
          </form>
        </div>
      ) : null}

      <section className="rounded-card border border-line bg-white px-5 py-2 md:px-7">
        {items.length ? <ul>{items.slice(0, SHOWN).map((i) => <ItemRow key={`${i.property?.id ?? ""}${i.kind}`} item={i} />)}</ul> : (
          <p className="py-4 text-sm text-slate-500">{all.length ? "Nothing matches." : <>No properties to let yet. <Link href="/properties/new" className="font-medium text-slate-900 underline">Add a property</Link></>}</p>
        )}
        {items.length > SHOWN ? <p className="border-t border-slate-200 py-3 text-sm text-slate-500">Showing the {SHOWN} most urgent of {items.length}. Search to find another.</p> : null}
      </section>
    </>
  );
}
