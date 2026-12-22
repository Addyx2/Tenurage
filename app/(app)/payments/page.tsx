import Link from "next/link";
import { Landmark, PoundSterling } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, buttonClass, EmptyState, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, STATE_TONE, URGENCY } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { refreshPayments } from "@/lib/payments/bank";
import { mayHavePaid } from "@/lib/payments/messages";
import { bankCheckedTo, countUnplaced, rentRows, settingsOf } from "@/lib/payments/store";
import { poundsLabel } from "@/lib/pounds";
import { londonDay } from "@/lib/time";

import { startTrackingAction } from "./actions";
import { h2, panel, Said, Waiting } from "./parts";

export const metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

/** The rent: what's late, what to say about it, and where every tenancy stands. */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = londonDay();
  const { agencyId } = user;
  if (!(await settingsOf(agencyId))) {
    return (
      <>
        <PageTitle title="Payments." subtitle="Not started yet." description="See who has paid their rent and who hasn't, and have Swarmp text the ones who are late. Tenurage only reads your bank account. It can't move money." />
        <Said {...sp} />
        {user.role === "ADMIN" ? (
          <form action={startTrackingAction} className={`${panel} max-w-xl`}>
            <label htmlFor="from" className={labelClass}>Track rent due from</label>
            <input id="from" name="from" type="date" required max={today} defaultValue={`${today.slice(0, 8)}01`} className={`mt-1 ${inputClass}`} />
            <p className="mt-2 text-sm text-slate-500">Nothing due before this counts as owed. You can add older arrears to a tenancy yourself.</p>
            <button className={`mt-4 ${buttonClass}`}>Start tracking rent</button>
          </form>
        ) : <EmptyState icon={PoundSterling} title="Payments isn't on yet" description="An admin at your agency can turn it on here." />}
      </>
    );
  }
  await refreshPayments(agencyId);
  const [rows, checkedTo, accounts, toMatch, waiting, broken] = await Promise.all([
    rentRows(agencyId, today),
    bankCheckedTo(agencyId),
    prisma.bankAccount.count({ where: { agencyId, followed: true } }),
    countUnplaced(agencyId),
    prisma.rentMessage.findMany({ where: { agencyId, status: "READY" }, include: { tenancy: { select: { property: { select: { address: true } } } } }, orderBy: [{ audience: "desc" }, { createdAt: "asc" }], take: 100 }),
    prisma.bankLink.findMany({ where: { agencyId, status: { in: ["EXPIRED", "ERROR"] } } }),
  ]);
  const maybe = await mayHavePaid(agencyId, rows);
  const late = rows.filter((r) => r.status.state === "overdue");
  const month = today.slice(0, 7);
  const due = rows.flatMap((r) => r.ledger.lines).filter((l) => l.dueOn.startsWith(month));
  const dueIn = due.reduce((n, l) => n + l.amountPence, 0);
  const still = due.reduce((n, l) => n + l.leftPence, 0);
  const owed = late.reduce((n, r) => n + r.ledger.owedPence, 0);
  const sorted = [...rows].sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || b.ledger.owedPence - a.ledger.owedPence || a.tenancy.property.address.localeCompare(b.tenancy.property.address));
  const figure = (label: string, value: string) => <div className="rounded-card border border-line bg-white p-5"><dt className="text-[13px] text-slate-500">{label}</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-[-0.01em]">{value}</dd></div>;

  return (
    <>
      <PageTitle
        title="Payments."
        subtitle={late.length ? `${late.length} ${late.length === 1 ? "tenancy is" : "tenancies are"} late.` : checkedTo ? "Nobody is late." : "Waiting for the bank."}
        description={checkedTo ? `The bank has been read up to the end of ${dayLabel(checkedTo)}.` : "Rent isn't called late until Tenurage has read the account it's paid into."}
        actions={<Link href="/payments/banks" className={subtleButtonClass}><Landmark className="h-4 w-4" /> Bank accounts</Link>}
      />
      <Said {...sp} />
      {broken.map((b) => <p key={b.id} role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{b.bankName} can&apos;t be read. <Link href="/payments/banks" className="font-medium underline">See why</Link></p>)}
      {!accounts ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Tenurage can&apos;t see any payments yet. <Link href="/payments/banks" className="font-medium underline">Add the account rent is paid into</Link>.</p> : null}
      {toMatch ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{toMatch} {toMatch === 1 ? "payment needs" : "payments need"} matching to a tenancy. <Link href="/payments/match" className="font-medium underline">Match {toMatch === 1 ? "it" : "them"}</Link></p> : null}
      <dl className="mb-4 grid gap-3 sm:grid-cols-3 lg:mb-6 lg:gap-4">
        {figure("Rent due so far this month", poundsLabel(dueIn))}
        {figure("Of that, paid", poundsLabel(dueIn - still))}
        {figure("Late, from any month", poundsLabel(owed))}
      </dl>
      <div className="space-y-4 lg:space-y-6">
        {waiting.length ? (
          <section className={panel}>
            <h2 className={h2}>Messages to check <span className="tabular text-[13px] font-normal text-slate-500">{waiting.length}</span></h2>
            <p className="text-sm text-slate-500">Swarmp wrote these. Each is sent by Swarmp Push once you approve it, and replies arrive in Reception.</p>
            <ul className="mt-2">{waiting.map((m) => <Waiting key={m.id} m={m} about={street(m.tenancy.property.address)} />)}</ul>
          </section>
        ) : null}
        {sorted.length ? (
          <section className={panel}>
            <h2 className={`${h2} mb-1`}>Rent <span className="tabular text-[13px] font-normal text-slate-500">{sorted.length}</span></h2>
            <ul>
              {sorted.map((r) => (
                <li key={r.tenancy.id} className="border-t border-slate-200 first:border-t-0">
                  <Link href={`/payments/${r.tenancy.id}`} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
                    <span className="min-w-0">
                      <span className="block text-[15px] font-medium group-hover:underline">{street(r.tenancy.property.address)}</span>
                      <span className="block break-words text-sm text-slate-500">{r.tenancy.tenants} · {poundsLabel(r.tenancy.rent * 100)} a month{r.tenancy.endOn && day(r.tenancy.endOn)! < today ? " · ended" : ""}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {r.ledger.owedPence && maybe.has(r.tenancy.id) ? <Badge tone="blue">May have paid</Badge> : null}
                      {r.paused ? <Badge tone="slate">Messages paused</Badge> : null}
                      <Badge tone={STATE_TONE[r.status.state]} className="tabular">{r.status.label}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : <EmptyState icon={PoundSterling} title="No rent to track yet" description="Payments follows the tenancies in Legals. Ones where the landlord collects the rent are left out." action={<Link href="/legals/new" className={buttonClass}>Add a tenancy</Link>} />}
      </div>
    </>
  );
}
