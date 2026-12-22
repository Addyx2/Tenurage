import Link from "next/link";

import { Badge, subtleButtonClass } from "@/components/ui";
import { needs, sums } from "@/lib/assets/rules";
import { plainAsset } from "@/lib/assets/store";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { isOpen, nextOn, stageInfo } from "@/lib/disposition/rules";
import { dealFacts } from "@/lib/disposition/store";
import { agreementLabel, percent } from "@/lib/legals/owners";
import { liveOn } from "@/lib/legals/owners-store";
import { stageOf, STAGES } from "@/lib/maintenance/rules";
import { money } from "@/lib/matching";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";
import { kindLabel, signState } from "@/lib/walkthroughs/rules";

const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";
const row = "group flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm";

function Panel({ id, title, add, addHref, empty, children }: { id: string; title: string; add: string; addHref: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section id={id} className={panel}>
      <div className="flex items-center justify-between gap-3"><h2 className={h2}>{title}</h2><Link href={addHref} className={`${subtleButtonClass} py-1.5`}>{add}</Link></div>
      {children.length ? <ul className="mt-2">{children}</ul> : <p className="mt-2 text-sm text-slate-500">{empty}</p>}
    </section>
  );
}

/** What Assets, Disposition, Legals, Maintenance and Walkthroughs hold on one property. */
export async function PropertyFeatures({ agencyId, propertyId, market }: { agencyId: string; propertyId: string; market: string }) {
  const today = londonDay();
  const where = { agencyId, propertyId };
  const [ownership, agreement, deals, tenancies, repairs, walkthroughs, held] = await Promise.all([
    prisma.ownership.findFirst({ where, include: { owners: { include: { landlord: { select: { id: true, name: true } } }, orderBy: { shareBp: "desc" } } } }),
    prisma.agreement.findFirst({ where: { ...where, ...liveOn(today) }, orderBy: { startOn: "asc" } }),
    prisma.deal.findMany({ where, orderBy: { createdAt: "desc" }, take: 6 }),
    market === "LET" ? prisma.tenancy.findMany({ where, orderBy: { startOn: "desc" }, take: 4 }) : [],
    prisma.repair.findMany({ where, orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 6 }),
    prisma.walkthrough.findMany({ where, include: { signOffs: { select: { name: true, signedAt: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.asset.findMany({ where: { ...where, status: { not: "GONE" } } }),
  ]);
  const assets = held.filter((a) => a.status === "HERE").map(plainAsset);
  const total = sums(assets, today);
  const pressing = assets.flatMap((a) => needs(a, today).map((n) => ({ a, n }))).slice(0, 4);
  const list = `/properties/${propertyId}/assets`;
  return (
    <>
      <Panel id="assets" title="Assets" add={held.length ? "Open" : "Start"} addHref={list} empty="Nothing recorded yet. Record what's here, what it's worth and when it needs a service.">
        {held.length
          ? [
              <li key="total"><Link href={list} className={row}><span className="font-medium group-hover:underline">{total.count} recorded{held.length > assets.length ? `, ${held.length - assets.length} to check` : ""}</span><span className="tabular text-slate-500">{total.replace ? `${poundsLabel(total.replace)} to replace` : "No prices yet"}</span></Link></li>,
              ...pressing.map(({ a, n }) => <li key={`${a.id}${n.label}`} className="border-t border-slate-200"><Link href={`${list}/${a.id}`} className={row}><span className="min-w-0 break-words font-medium group-hover:underline">{a.name}</span><Badge tone={STATE_TONE[n.state]} className="tabular">{n.label}</Badge></Link></li>),
            ]
          : []}
      </Panel>
      <Panel id="owner" title={market === "SALE" ? "Seller" : "Landlord"} add={ownership ? "Change" : "Add"} addHref={`/legals/ownerships/${propertyId}`} empty="Nobody recorded.">
        {ownership || agreement
          ? [
              ...(ownership?.owners ?? []).map((o) => <li key={o.landlord.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/legals/landlords/${o.landlord.id}`} className={row}><span className="min-w-0 break-words font-medium group-hover:underline">{o.landlord.name}</span>{o.shareBp < 10_000 ? <span className="tabular text-slate-500">{percent(o.shareBp)}</span> : null}</Link></li>),
              <li key="agreement" className="border-t border-slate-200 first:border-t-0"><Link href={agreement ? `/legals/agreements/${agreement.id}` : `/legals/agreements/new?property=${propertyId}`} className={row}><span className="font-medium group-hover:underline">Agreement</span><span className="text-slate-500">{agreement ? agreementLabel(agreement.kind) : "None recorded"}</span></Link></li>,
            ]
          : []}
      </Panel>
      <Panel id="offers" title="Offers" add="Record" addHref={`/disposition/new?property=${propertyId}`} empty="None yet.">
        {deals.map((d) => {
          const next = nextOn(dealFacts(d), today);
          return <li key={d.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/disposition/${d.id}`} className={row}><span><span className="font-medium group-hover:underline">{d.name}</span> <span className="tabular text-slate-500">{money(d.amount, d.market)}</span></span>{isOpen(d.stage) && next ? <Badge tone={STATE_TONE[next.state]} className="tabular">{next.label}</Badge> : <Badge tone={stageInfo(d.stage).tone}>{stageInfo(d.stage).label}</Badge>}</Link></li>;
        })}
      </Panel>
      {market === "LET" ? (
        <Panel id="tenancies" title="Tenancies" add="Add" addHref={`/legals/new?property=${propertyId}`} empty="None recorded.">
          {tenancies.map((t) => <li key={t.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/legals/${t.id}`} className={row}><span className="min-w-0 break-words font-medium group-hover:underline">{t.tenants}</span><span className="tabular text-slate-500">{t.endOn ? `Ended ${dayLabel(day(t.endOn)!)}` : `From ${dayLabel(day(t.startOn)!)}`}</span></Link></li>)}
        </Panel>
      ) : null}
      <Panel id="repairs" title="Repairs" add="Log" addHref={`/maintenance/new?property=${propertyId}`} empty="None logged.">
        {repairs.map((r) => <li key={r.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/maintenance/${r.id}`} className={row}><span className="min-w-0 break-words font-medium group-hover:underline">{r.title}</span><Badge tone={r.status === "OPEN" ? "amber" : "slate"}>{STAGES[stageOf(r)]}</Badge></Link></li>)}
      </Panel>
      <Panel id="walkthroughs" title="Walkthroughs" add="Start" addHref={`/walkthroughs/new?property=${propertyId}`} empty="None yet.">
        {walkthroughs.map((w) => <li key={w.id} className="border-t border-slate-200 first:border-t-0"><Link href={`/walkthroughs/${w.id}`} className={row}><span className="font-medium group-hover:underline">{kindLabel(w.kind)}</span><span className="tabular text-slate-500">{dayLabel(londonDay(w.createdAt))}{w.status !== "LOCKED" ? ", not locked" : signState(w.signOffs) ? `, ${signState(w.signOffs)!.label}` : ""}</span></Link></li>)}
      </Panel>
    </>
  );
}
