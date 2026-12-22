import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarPlus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { ContactButtons } from "@/components/people";
import { street } from "@/components/PropertyCard";
import { Badge, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { slotLabel } from "@/lib/linkbot/campaign";
import { STAGES, stageOf } from "@/lib/maintenance/rules";
import { partnerTrade } from "@/lib/partners";

import { archivePartnerAction } from "../actions";

export const metadata = { title: "Partner" };
export const dynamic = "force-dynamic";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const allDay = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });

export default async function PartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await prisma.partner.findFirst({ where: { id, agencyId: user.agencyId }, include: { events: { where: { endAt: { gte: new Date() } }, include: { property: { select: { address: true } } }, orderBy: { startAt: "asc" }, take: 20 }, repairs: { include: { property: { select: { address: true } } }, orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 30 } } });
  if (!p) notFound();
  const rows: [string, React.ReactNode][] = [
    ["Ask for", p.contact],
    ["Phone", p.phone ? displayPhone(p.phone) : ""],
    ["Email", p.email ? <a href={`mailto:${p.email}`} className="underline">{p.email}</a> : ""],
    ["Website", p.website ? <a href={p.website} target="_blank" rel="noreferrer" className="underline">{p.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a> : ""],
    ["Covers", p.areas.join(", ") || "Anywhere"],
  ];
  return (
    <>
      <Link href="/partners" className="mt-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 md:mt-8"><ArrowLeft className="h-4 w-4" /> Partners</Link>
      <PageTitle
        title={p.name}
        description={partnerTrade(p)}
        actions={
          <>
            <Link href={`/partners/${p.id}/edit`} className={subtleButtonClass}>Edit</Link>
            <form action={archivePartnerAction}><input type="hidden" name="partnerId" value={p.id} /><button name="archive" value={p.archivedAt ? "0" : "1"} className={subtleButtonClass}>{p.archivedAt ? "Use again" : "Stop using"}</button></form>
          </>
        }
      />
      {p.archivedAt ? <p className="mb-4 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">You&apos;ve stopped using them, so they&apos;re left out of lists.</p> : null}
      <div className="grid items-start gap-4 xl:grid-cols-2 xl:gap-6">
        <section className={panel}>
          <h2 className={h2}>Details</h2>
          <dl className="mt-3 text-sm">
            {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex gap-4 border-t border-slate-100 py-2.5 first:border-t-0"><dt className="w-20 shrink-0 text-slate-500">{label}</dt><dd className="tabular min-w-0 break-words">{value}</dd></div>)}
          </dl>
          {p.phone ? <ContactButtons className="mt-4" push={`partner:${p.id}`} phone={p.phone} name={p.contact || p.name} /> : null}
          {p.notes ? <p className="mt-5 whitespace-pre-wrap border-t border-slate-100 pt-4 text-[15px] leading-relaxed text-slate-700">{p.notes}</p> : null}
        </section>
        <section className={panel}>
          <div className="flex items-center justify-between gap-3"><h2 className={h2}>Coming up</h2>{p.archivedAt ? null : <Link href={`/calendar/new?partner=${p.id}`} className={subtleButtonClass}><CalendarPlus className="h-4 w-4" /> Add</Link>}</div>
          {p.events.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing in the Calendar with them.</p> : (
            <ul className="mt-2">
              {p.events.map((e) => (
                <li key={e.id} className="border-t border-slate-100 py-3 text-sm first:border-t-0">
                  <Link href={`/calendar/${e.id}`} className="font-medium hover:underline">{e.title}</Link>
                  <p className="tabular text-slate-500">{e.allDay ? allDay.format(e.startAt) : slotLabel(e.startAt)}{e.property ? ` · ${street(e.property.address)}` : ""}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        {p.repairs.length ? (
          <section className={panel}>
            <h2 className={h2}>Repairs</h2>
            <ul className="mt-2">
              {p.repairs.map((r) => (
                <li key={r.id} className="border-t border-slate-100 first:border-t-0">
                  <Link href={`/maintenance/${r.id}`} className="group flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><span className="min-w-0"><span className="block break-words font-medium group-hover:underline">{r.title}</span><span className="text-slate-500">{street(r.property.address)}</span></span><Badge tone={r.status === "OPEN" ? "amber" : "slate"}>{STAGES[stageOf(r)]}</Badge></Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
