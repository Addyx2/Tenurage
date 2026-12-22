import Link from "next/link";
import { Plus, Scale } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { legalItems, tenancyFacts, type Due } from "@/lib/legals/store";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";

export const metadata = { title: "Legals" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";

function DueList({ title, note, items }: { title: string; note?: string; items: Due[] }) {
  if (!items.length) return null;
  return (
    <section className={panel}>
      <h2 className="text-lg font-semibold tracking-[-0.01em]">{title} <span className="tabular text-[13px] font-normal text-slate-500">{items.length}</span></h2>
      {note ? <p className="text-sm text-slate-500">{note}</p> : null}
      <ul className="mt-1">
        {items.map((i) => (
          <li key={i.key} className="border-t border-slate-200 first:border-t-0">
            <Link href={`/legals/${i.tenancyId}`} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
              <span className="min-w-0"><span className="block text-[15px] font-medium group-hover:underline">{i.label}</span><span className="block break-words text-sm text-slate-500">{street(i.address)} · {i.tenants}</span></span>
              <Badge tone={STATE_TONE[i.status.state]} className="tabular">{i.status.label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the agency's tenancies need, most urgent first, then every tenancy. */
export default async function LegalsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const ended = (await searchParams).show === "ended";
  const today = toDate(londonDay())!;
  const live = { agencyId: user.agencyId, OR: [{ endOn: null }, { endOn: { gte: today } }] };
  const past = { agencyId: user.agencyId, endOn: { lt: today } };
  const [items, tenancies, endedCount] = await Promise.all([
    legalItems(user.agencyId),
    prisma.tenancy.findMany({ where: ended ? past : live, include: { property: { select: { address: true } } }, orderBy: ended ? { endOn: "desc" } : { property: { address: "asc" } }, take: 500 }),
    prisma.tenancy.count({ where: past }),
  ]);
  const by = (state: string) => items.filter((i) => i.status.state === state);
  const overdue = by("overdue");
  const soon = by("soon");
  const missing = by("missing");
  const subtitle = overdue.length || soon.length ? `${overdue.length} overdue, ${soon.length} coming up.` : missing.length ? "Nothing overdue in what's recorded." : "Nothing to do.";
  return (
    <>
      <PageTitle
        title="Legals."
        subtitle={subtitle}
        description="Tenancy paperwork, notices and their deadlines, for England. Tenurage keeps the dates: check anything you're unsure of with your solicitor."
        actions={
          <>
            {ended || endedCount ? <Link href={ended ? "/legals" : "/legals?show=ended"} className={subtleButtonClass}>{ended ? "Current tenancies" : `Ended (${endedCount})`}</Link> : null}
            <Link href="/legals/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a tenancy</Link>
          </>
        }
      />
      <div className="space-y-4">
        {!ended ? (
          <>
            <DueList title="Overdue" items={overdue} />
            <DueList title="Coming up" items={soon} />
            <DueList title="Nothing recorded yet" note="Tenurage can't tell whether these were done until you add them." items={missing} />
          </>
        ) : null}
        {tenancies.length ? (
          <section className={panel}>
            <h2 className="mb-1 text-lg font-semibold tracking-[-0.01em]">{ended ? "Ended" : "Tenancies"} <span className="tabular text-[13px] font-normal text-slate-500">{tenancies.length}</span></h2>
            <ul>
              {tenancies.map((t) => {
                const f = tenancyFacts(t);
                return (
                  <li key={t.id} className="border-t border-slate-200 first:border-t-0">
                    <Link href={`/legals/${t.id}`} className="group flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3.5">
                      <span className="min-w-0"><span className="block text-[15px] font-medium group-hover:underline">{street(t.property.address)}</span><span className="block break-words text-sm text-slate-500">{t.tenants}</span></span>
                      <span className="tabular text-sm text-slate-500">{money(t.rent, "LET")} · {f.endOn ? `ended ${dayLabel(f.endOn)}` : `${f.startOn > londonDay() ? "starts" : "since"} ${dayLabel(f.startOn)}`}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : <EmptyState icon={Scale} title={ended ? "No ended tenancies" : "No tenancies yet"} description="Add the tenancies you look after, and Tenurage shows what each one still needs: right to rent, written terms, the deposit, and any notices." action={<Link href="/legals/new" className={buttonClass}>Add a tenancy</Link>} />}
      </div>
    </>
  );
}
