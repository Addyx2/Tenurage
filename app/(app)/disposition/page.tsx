import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { KeyRound, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { doneWord, isOpen, nextOn, stageInfo, stepsDone, stepsFor } from "@/lib/disposition/rules";
import { dealFacts } from "@/lib/disposition/store";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

import { DispositionTabs } from "./records";

export const metadata = { title: "Disposition" };
export const dynamic = "force-dynamic";

const include = { property: { select: { address: true, price: true } } } satisfies Prisma.DealInclude;
type Row = Prisma.DealGetPayload<{ include: typeof include }>;

const MARKETS = [{ key: "LET", label: "To let" }, { key: "SALE", label: "For sale" }] as const;

/** Offers on what's for sale and to let, until each is sold, let or off. The ones that went through are in Sales and Lettings. */
export default async function DispositionPage({ searchParams }: { searchParams: Promise<{ market?: string; show?: string }> }) {
  const user = await requireUser();
  const q = await searchParams;
  const counts = await prisma.deal.groupBy({ by: ["market"], where: { agencyId: user.agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } }, _count: true });
  const openIn = (m: string) => counts.find((c) => c.market === m)?._count ?? 0;
  const market = MARKETS.find((m) => m.key === q.market)?.key ?? (openIn("LET") || !openIn("SALE") ? "LET" : "SALE");
  const [open, closed] = await Promise.all([
    prisma.deal.findMany({ where: { agencyId: user.agencyId, market, stage: { in: ["OFFERED", "ACCEPTED"] } }, include, orderBy: [{ offeredOn: "asc" }, { createdAt: "asc" }] }),
    prisma.deal.findMany({ where: { agencyId: user.agencyId, market, stage: { in: ["DECLINED", "WITHDRAWN", "FALLEN_THROUGH"] } }, include, orderBy: [{ closedOn: "desc" }, { updatedAt: "desc" }], take: 30 }),
  ]);
  const word = doneWord(market);
  const columns = [
    { key: "offers", label: "Offers in", rows: open.filter((d) => d.stage === "OFFERED"), empty: "No offers waiting" },
    { key: "agreed", label: `${market === "SALE" ? "Sale" : "Let"} agreed`, rows: open.filter((d) => d.stage === "ACCEPTED"), empty: "Nothing agreed yet" },
    { key: "closed", label: "Didn't go ahead", rows: closed, empty: "None" },
  ];
  const tab = columns.find((c) => c.key === q.show) ?? columns[0]!;
  const pill = (on: boolean) => cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600");
  return (
    <>
      <PageTitle title="Offers." subtitle={open.length ? `${columns[0]!.rows.length} to decide, ${columns[1]!.rows.length} agreed.` : "No offers open."} description="Offers coming in and going through. Once one completes, it moves to Sales or Lettings." actions={<Link href="/disposition/new" className={buttonClass}><Plus className="h-4 w-4" /> Record an offer</Link>} />
      <DispositionTabs here="/disposition" />
      <nav aria-label="For sale or to let" className="mb-6 flex gap-1.5">
        {MARKETS.map((m) => <Link key={m.key} href={`/disposition?market=${m.key}`} aria-current={market === m.key ? "page" : undefined} className={pill(market === m.key)}>{m.label} <span className="opacity-60">{openIn(m.key)}</span></Link>)}
      </nav>
      {open.length + closed.length === 0 ? (
        <EmptyState icon={KeyRound} title={`No offers open on what's ${market === "SALE" ? "for sale" : "to let"}`} description={`Record an offer here, or from an offer in Reception. Tenurage takes it through every step until it's ${word.toLowerCase()}.`} action={<Link href="/disposition/new" className={buttonClass}>Record an offer</Link>} />
      ) : (
        <>
          <nav aria-label="Stage" className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden">
            {columns.map((c) => <Link key={c.key} href={`/disposition?market=${market}&show=${c.key}`} aria-current={tab === c ? "page" : undefined} className={pill(tab === c)}>{c.label} <span className="opacity-60">{c.rows.length}</span></Link>)}
          </nav>
          <div className="grid items-start gap-6 lg:grid-cols-3 lg:gap-4">
            {columns.map((c) => (
              <section key={c.key} aria-label={c.label} className={cn("min-w-0", tab !== c && "hidden lg:block")}>
                <h2 className="mb-3 text-sm font-semibold">{c.label} <span className="font-normal text-slate-500">{c.rows.length}</span></h2>
                <ul className="space-y-3">
                  {c.rows.length === 0 ? <li className="rounded-card border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">{c.empty}</li> : null}
                  {c.rows.map((d) => <DealCard key={d.id} d={d} />)}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function DealCard({ d }: { d: Row }) {
  const next = nextOn(dealFacts(d), londonDay());
  const steps = stepsFor(d.market);
  const done = Object.keys(stepsDone(d.steps)).length;
  const info = stageInfo(d.stage);
  return (
    <li className="relative rounded-card border border-line bg-white p-4 transition hover:shadow-card-hover">
      <div className="flex items-baseline justify-between gap-3">
        <Link href={`/disposition/${d.id}`} className="min-w-0 truncate text-[15px] font-medium after:absolute after:inset-0">{street(d.property.address)}</Link>
        <span className="tabular shrink-0 text-sm font-semibold">{money(d.amount, d.market)}</span>
      </div>
      <p className="mt-0.5 truncate text-sm text-slate-500">{d.name}</p>
      {d.stage === "ACCEPTED" ? (
        <div className="mt-3" aria-label={`${done} of ${steps.length} steps done`} role="img"><div className="flex gap-1">{steps.map((s, i) => <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", i < done ? "bg-slate-900" : "bg-slate-200")} />)}</div></div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {isOpen(d.stage) ? next ? <Badge tone={STATE_TONE[next.state]} className="tabular">{next.label}</Badge> : null : <Badge tone={info.tone}>{info.label}{d.closedOn ? ` ${dayLabel(day(d.closedOn)!)}` : ""}</Badge>}
      </div>
    </li>
  );
}
