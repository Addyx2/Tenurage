import Link from "next/link";
import { CheckCircle2, ShieldCheck } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CATEGORIES, SOON_DAYS } from "@/lib/compliance";
import { complianceItems, countStates, type Item } from "@/lib/compliance-store";
import { cn } from "@/lib/utils";

import { ItemRow } from "./ItemRow";

export const metadata = { title: "Compliance: due" };
export const dynamic = "force-dynamic";

const SHOWN = 50;
const panel = "rounded-card border border-line bg-white p-5 md:p-7";

function DueList({ title, items }: { title: string; items: Item[] }) {
  if (items.length === 0) return null;
  return (
    <section className={panel}>
      <h2 className="mb-1 text-lg font-semibold tracking-[-0.01em]">{title} <span className="tabular text-[13px] font-normal text-slate-500">{items.length}</span></h2>
      <ul>{items.slice(0, SHOWN).map((i) => <ItemRow key={`${i.property?.id ?? ""}${i.kind}`} item={i} named />)}</ul>
      {items.length > SHOWN ? <p className="border-t border-slate-200 pt-3 text-sm text-slate-500">And {items.length - SHOWN} more. Open a category above to see them all.</p> : null}
    </section>
  );
}

/** The main screen: a card for each category, then what needs doing, most urgent first. */
export default async function CompliancePage() {
  const user = await requireUser();
  const items = await complianceItems(user.agencyId);
  const total = countStates(items);
  const anyProperties = items.some((i) => i.property);
  const cards = CATEGORIES.map((c) => ({ ...c, ...countStates(items.filter((i) => c.kinds.includes(i.kind))) }));
  const gaps = cards.filter((c) => c.missing > 0);
  const subtitle = total.overdue || total.soon ? `${total.overdue} overdue, ${total.soon} coming up.` : total.missing ? "Nothing overdue in what's recorded." : "Nothing to do.";
  return (
    <>
      <PageTitle title="Due." subtitle={subtitle} actions={<Link href="/import" className={subtleButtonClass}>Import expiry dates</Link>} />

      <ul aria-label="Categories" className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-4">
        {cards.map((c) => {
          const main = c.overdue ? `${c.overdue} overdue` : c.soon ? `${c.soon} coming up` : c.missing ? `${c.missing} to record` : !anyProperties && !c.agency ? "No properties yet" : "Up to date";
          const rest = [c.overdue && c.soon ? `${c.soon} coming up` : null, (c.overdue || c.soon) && c.missing ? `${c.missing} to record` : null].filter(Boolean).join(", ");
          return (
            <li key={c.slug}>
              <Link href={`/compliance/${c.slug}`} className="flex h-full flex-col rounded-card border border-line bg-white p-4 transition duration-200 hover:border-slate-300 hover:shadow-card-hover md:p-5">
                <span className="text-sm font-medium text-slate-900">{c.label}</span>
                <span className={cn("tabular mt-3 text-lg font-medium tracking-[-0.02em] md:text-xl", c.overdue ? "text-red-700" : c.soon ? "text-amber-800" : c.missing ? "text-slate-900" : "text-slate-500")}>{main}</span>
                {rest ? <span className="tabular mt-0.5 text-xs text-slate-500">{rest}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="space-y-4">
        {!anyProperties ? <EmptyState icon={ShieldCheck} title="No properties to let yet" description="Compliance tracks the properties you have to let or already let. Add one and it appears here." action={<><Link href="/properties/new" className={buttonClass}>Add a property</Link><Link href="/import" className={subtleButtonClass}>Import</Link></>} /> : null}
        <DueList title="Overdue" items={items.filter((i) => i.status.state === "overdue")} />
        <DueList title="Coming up" items={items.filter((i) => i.status.state === "soon")} />
        {gaps.length ? (
          <section className={panel}>
            <h2 className="text-lg font-semibold tracking-[-0.01em]">Nothing recorded yet</h2>
            <p className="mb-1 text-sm text-slate-500">Tenurage can&apos;t warn you about these until you add them.</p>
            <ul>
              {gaps.map((c) => (
                <li key={c.slug} className="border-t border-slate-200 first:border-t-0">
                  <Link href={`/compliance/${c.slug}?show=missing`} className="group flex items-center justify-between gap-4 py-3.5 text-[15px]">
                    <span className="font-medium group-hover:underline">{c.label}</span>
                    <span className="tabular text-sm text-slate-500">{c.missing} {c.agency ? (c.missing === 1 ? "membership" : "memberships") : c.missing === 1 ? "property" : "properties"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {anyProperties && !total.overdue && !total.soon && !total.missing ? <EmptyState icon={CheckCircle2} title="Everything is up to date" description={`Things appear here ${SOON_DAYS} days before they run out.`} /> : null}
      </div>
    </>
  );
}
