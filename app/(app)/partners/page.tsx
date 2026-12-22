import Link from "next/link";
import { Handshake, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { ContactButtons } from "@/components/people";
import { EmptyState, buttonClass, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PARTNER_KINDS, isPartnerKind, partnerTrade, type PartnerKind } from "@/lib/partners";
import { cn } from "@/lib/utils";

export const metadata = { title: "Partners" };
export const dynamic = "force-dynamic";

/** The outside people and firms the agency works with. */
export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string; show?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const kind = isPartnerKind(sp.kind) ? sp.kind : null;
  const archived = sp.show === "archived";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const all = await prisma.partner.findMany({ where: { agencyId: user.agencyId }, orderBy: { name: "asc" } });
  const inUse = all.filter((p) => !p.archivedAt);
  const list = archived ? all.filter((p) => p.archivedAt) : inUse;
  const words = q.toLowerCase();
  const shown = list.filter((p) => (!kind || p.kind === kind) && (!words || [p.name, p.trade, p.contact, ...p.areas].some((x) => x.toLowerCase().includes(words))));
  const kinds = (Object.keys(PARTNER_KINDS) as PartnerKind[]).filter((k) => list.some((p) => p.kind === k));
  const href = (k: PartnerKind | null) => {
    const s = new URLSearchParams({ ...(archived ? { show: "archived" } : {}), ...(k ? { kind: k } : {}), ...(q ? { q } : {}) }).toString();
    return s ? `/partners?${s}` : "/partners";
  };
  const pill = (on: boolean) => cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900");

  return (
    <>
      <PageTitle
        title="Partners."
        subtitle={archived ? "The ones you've stopped using." : inUse.length ? `${inUse.length} you work with.` : undefined}
        description="People outside the agency: contractors, solicitors, referencing firms and the rest."
        actions={
          <>
            {archived ? <Link href="/partners" className={subtleButtonClass}>Back to partners</Link> : all.length > inUse.length ? <Link href="/partners?show=archived" className={subtleButtonClass}>Not in use ({all.length - inUse.length})</Link> : null}
            <Link href="/partners/new" className={buttonClass}><Plus className="h-4 w-4" /> Add a partner</Link>
          </>
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={Handshake} title={archived ? "Nobody here" : "No partners yet"} description={archived ? undefined : "Add the gas engineer you call first, then the solicitors and referencing firms you use."} action={archived ? undefined : <Link href="/partners/new" className={buttonClass}>Add a partner</Link>} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-1.5">
            <Link href={href(null)} aria-current={!kind ? "page" : undefined} className={pill(!kind)}>All</Link>
            {kinds.map((k) => <Link key={k} href={href(k)} aria-current={kind === k ? "page" : undefined} className={pill(kind === k)}>{PARTNER_KINDS[k].many}</Link>)}
            <form action="/partners" role="search" className="w-full sm:ml-auto sm:w-64">
              {kind ? <input type="hidden" name="kind" value={kind} /> : null}
              {archived ? <input type="hidden" name="show" value="archived" /> : null}
              <input type="search" name="q" defaultValue={q} aria-label="Search partners" placeholder="Name, trade or area" className={`${inputClass} py-2`} />
            </form>
          </div>
          {shown.length === 0 ? <EmptyState icon={Handshake} title="Nobody matches" action={<Link href={archived ? "/partners?show=archived" : "/partners"} className={subtleButtonClass}>Show all</Link>} /> : (
            <ul className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {shown.map((p) => (
                <li key={p.id} className="relative flex flex-col rounded-card border border-line bg-white p-5 transition duration-200 hover:border-slate-300 hover:shadow-card-hover">
                  <Link href={`/partners/${p.id}`} className="text-[15px] font-medium after:absolute after:inset-0">{p.name}</Link>
                  <p className="text-sm text-slate-500">{partnerTrade(p)}{p.contact ? ` · ${p.contact}` : ""}</p>
                  <div className="relative z-10 mt-auto flex items-center justify-between gap-2 pt-4">
                    <span className="truncate text-xs text-slate-500">{p.areas.join(", ") || "Anywhere"}</span>
                    {p.phone ? <ContactButtons compact push={`partner:${p.id}`} phone={p.phone} name={p.contact || p.name} /> : <span className="py-2 text-xs text-slate-500">No phone</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
