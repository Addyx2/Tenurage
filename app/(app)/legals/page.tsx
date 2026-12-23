import Link from "next/link";
import { CheckCircle2, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { buttonClass, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import type { State } from "@/lib/compliance";
import { ownerItems } from "@/lib/legals/owners-store";
import { legalItems } from "@/lib/legals/store";
import { cn } from "@/lib/utils";

import { h2, panel, Rows, type RowProps } from "./parts";

export const metadata = { title: "Legals: due" };
export const dynamic = "force-dynamic";

const SHOWN = 50;

/** What everything in Legals needs, most urgent first, and the way in to each part of it. */
export default async function LegalsPage() {
  const user = await requireUser();
  const [tenancies, owners] = await Promise.all([legalItems(user.agencyId), ownerItems(user.agencyId)]);
  const notices = tenancies.filter((i) => i.notice);
  const paperwork = tenancies.filter((i) => !i.notice);
  const area = (a: string) => owners.filter((i) => i.area === a);
  const cards = [
    { href: "/legals/landlords", label: "Landlords", items: area("landlords") },
    { href: "/legals/ownerships", label: "Ownerships", items: area("ownerships") },
    { href: "/legals/agreements", label: "Agreements", items: [...paperwork, ...area("agreements")] },
    { href: "/legals/notices", label: "Notices", items: notices },
    { href: "/legals/other", label: "Other", items: area("other") },
  ].map((c) => ({ ...c, overdue: c.items.filter((i) => i.status.state === "overdue").length, soon: c.items.filter((i) => i.status.state === "soon").length, missing: c.items.filter((i) => i.status.state === "missing").length }));

  const all: (RowProps & { state: State; date: string })[] = [
    ...tenancies.map((i) => ({ id: i.key, href: `/legals/${i.tenancyId}`, title: i.label, detail: `${street(i.address)} · ${i.tenants}`, status: i.status, state: i.status.state, date: i.status.date ?? "9999" })),
    ...owners.map((i) => ({ id: i.key, href: i.href, title: i.label, detail: [i.area === "landlords" ? i.about : street(i.about), i.detail].filter(Boolean).join(" · "), status: i.status, state: i.status.state, date: i.status.date ?? "9999" })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const overdue = all.filter((i) => i.state === "overdue");
  const soon = all.filter((i) => i.state === "soon");
  const gaps = cards.filter((c) => c.missing);
  const subtitle = overdue.length || soon.length ? `${overdue.length} overdue, ${soon.length} coming up.` : gaps.length ? "Nothing overdue in what's recorded." : "Nothing to do.";
  const list = (title: string, rows: RowProps[]) => (rows.length ? <Rows title={title} count={rows.length} rows={rows.slice(0, SHOWN)} note={rows.length > SHOWN ? `The first ${SHOWN}. Open a page above to see them all.` : undefined} /> : null);
  return (
    <>
      <PageTitle title="Legals." subtitle={subtitle} description="Owners, agreements, notices and their deadlines, for England. Tenurage keeps the dates: check anything you're unsure of with your solicitor." actions={<Link href="/legals/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a tenancy</Link>} />
      <ul aria-label="Pages" className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-5">
        {cards.map((c) => (
          <li key={c.href}>
            <Link href={c.href} className="flex h-full flex-col rounded-card border border-line bg-white p-4 transition duration-200 hover:border-slate-300 hover:shadow-card-hover md:p-5">
              <span className="text-sm font-medium text-slate-900">{c.label}</span>
              <span className={cn("tabular mt-3 text-lg font-medium tracking-[-0.02em]", c.overdue ? "text-red-700" : c.soon ? "text-amber-800" : c.missing ? "text-slate-900" : "text-slate-500")}>{c.overdue ? `${c.overdue} overdue` : c.soon ? `${c.soon} coming up` : c.missing ? `${c.missing} to record` : "Nothing due"}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="space-y-4">
        {list("Overdue", overdue)}
        {list("Coming up", soon)}
        {gaps.length ? (
          <section className={panel}>
            <h2 className={h2}>Nothing recorded yet</h2>
            <p className="mb-1 text-sm text-slate-500">Tenurage can&apos;t tell whether these were done until you add them.</p>
            <ul>
              {gaps.map((c) => (
                <li key={c.href} className="border-t border-slate-200 first:border-t-0">
                  <Link href={c.href} className="group flex items-center justify-between gap-4 py-3.5 text-[15px]"><span className="font-medium group-hover:underline">{c.label}</span><span className="tabular text-sm text-slate-500">{c.missing} to record</span></Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {!overdue.length && !soon.length && !gaps.length ? <EmptyState icon={CheckCircle2} title="Nothing to do" description="Add a property, a landlord or a tenancy, and what each one still needs shows here." /> : null}
      </div>
    </>
  );
}
