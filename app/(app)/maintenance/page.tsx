import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Plus, Wrench } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { STATE_TONE } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { stageOf, targetDay, targetStatus, urgencyOf, type Stage } from "@/lib/maintenance/rules";
import { poundsLabel } from "@/lib/pounds";
import { cn } from "@/lib/utils";

export const metadata = { title: "Maintenance" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const include = { property: { select: { address: true } }, partner: { select: { name: true } }, assignee: { select: { firstName: true, lastName: true } } } satisfies Prisma.RepairInclude;
type Row = Prisma.RepairGetPayload<{ include: typeof include }>;

const COLUMNS: { key: string; label: string; stages: Stage[]; empty: string }[] = [
  { key: "arrange", label: "To arrange", stages: ["ARRANGE"], empty: "Everything has someone on it" },
  { key: "going", label: "In hand", stages: ["WAITING", "BOOKED"], empty: "Nothing booked in" },
  { key: "check", label: "Is it fixed?", stages: ["CHECK"], empty: "No visits to follow up" },
];

/** Repairs as a board: who still needs finding, what's booked, and what to follow up. */
export default async function MaintenancePage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const { show } = await searchParams;
  const done = show === "done";
  const [open, closed, closedCount] = await Promise.all([
    prisma.repair.findMany({ where: { agencyId: user.agencyId, status: "OPEN" }, include, orderBy: { createdAt: "asc" } }),
    done ? prisma.repair.findMany({ where: { agencyId: user.agencyId, status: { not: "OPEN" } }, include, orderBy: { doneAt: "desc" }, take: 60 }) : [],
    prisma.repair.count({ where: { agencyId: user.agencyId, status: { not: "OPEN" } } }),
  ]);
  const now = new Date();
  open.sort((a, b) => targetDay(a).localeCompare(targetDay(b)));
  const inColumn = (c: (typeof COLUMNS)[number]) => open.filter((r) => c.stages.includes(stageOf(r, now)));
  const tab = COLUMNS.find((c) => c.key === show) ?? COLUMNS[0]!;
  const late = open.filter((r) => targetStatus(r).state === "overdue").length;

  return (
    <>
      <PageTitle
        title="Maintenance."
        subtitle={open.length ? `${open.length} open${late ? `, ${late} past target` : ""}.` : "Nothing to fix."}
        actions={
          <>
            <Link href={done ? "/maintenance" : "/maintenance?show=done"} className={subtleButtonClass}>{done ? "Open repairs" : `Done (${closedCount})`}</Link>
            <Link href="/maintenance/new" className={buttonClass}><Plus className="h-4 w-4" /> Log a repair</Link>
          </>
        }
      />
      {done ? (
        closed.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{closed.map((r) => <RepairCard key={r.id} r={r} now={now} />)}</ul> : <EmptyState icon={Wrench} title="Nothing finished yet" description="Repairs you close are kept here, with their history." />
      ) : open.length === 0 ? (
        <EmptyState icon={Wrench} title="No open repairs" description="Log one here, or from a repair enquiry in Reception. Each keeps a history of who did what and when." action={<Link href="/maintenance/new" className={buttonClass}>Log a repair</Link>} />
      ) : (
        <>
          <nav aria-label="Stage" className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden">
            {COLUMNS.map((c) => <Link key={c.key} href={`/maintenance?show=${c.key}`} aria-current={tab === c ? "page" : undefined} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", tab === c ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600")}>{c.label} <span className="opacity-60">{inColumn(c).length}</span></Link>)}
          </nav>
          <div className="grid items-start gap-6 lg:grid-cols-3 lg:gap-4">
            {COLUMNS.map((c) => (
              <section key={c.key} aria-label={c.label} className={cn("min-w-0", tab !== c && "hidden lg:block")}>
                <h2 className="mb-3 text-sm font-semibold">{c.label} <span className="font-normal text-slate-500">{inColumn(c).length}</span></h2>
                <ul className="space-y-3">
                  {inColumn(c).length === 0 ? <li className="rounded-card border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">{c.empty}</li> : null}
                  {inColumn(c).map((r) => <RepairCard key={r.id} r={r} now={now} />)}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function RepairCard({ r, now }: { r: Row; now: Date }) {
  const urgency = urgencyOf(r.urgency);
  const target = targetStatus(r);
  const stage = stageOf(r, now);
  const who = [r.partner?.name, r.assignee ? `${r.assignee.firstName} ${r.assignee.lastName}` : null].filter(Boolean).join(", ");
  const line = r.visitAt && r.status === "OPEN" ? `${stage === "CHECK" ? "Visit was" : "Visit"} ${when.format(r.visitAt)}` : stage === "WAITING" ? "No visit booked yet" : r.doneAt ? `${r.status === "DONE" ? "Fixed" : "Closed"} ${date.format(r.doneAt)}${r.costPence !== null ? ` · ${poundsLabel(r.costPence)}` : ""}` : null;
  return (
    <li className="relative rounded-card border border-line bg-white p-4 transition hover:shadow-card-hover">
      <Link href={`/maintenance/${r.id}`} className="block break-words text-[15px] font-medium after:absolute after:inset-0">{r.title}</Link>
      <p className="mt-0.5 truncate text-sm text-slate-500">{street(r.property.address)}</p>
      {who || line ? <p className="mt-2.5 text-sm">{[who, line].filter(Boolean).join(" · ")}</p> : null}
      {r.status === "OPEN" ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge tone={urgency.tone}>{urgency.label}</Badge>
          <Badge tone={target.state === "ok" ? "neutral" : STATE_TONE[target.state]} className="tabular">{target.label}</Badge>
        </div>
      ) : null}
    </li>
  );
}
