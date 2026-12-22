import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { rentRows, unplaced } from "@/lib/payments/store";
import { poundsLabel } from "@/lib/pounds";

import { placePaymentAction } from "../actions";
import { h2, panel, quiet, Said } from "../parts";

export const metadata = { title: "Match payments" };
export const dynamic = "force-dynamic";

/** Payments nobody has placed, with whose each might be; then the latest ones that have been. */
export default async function MatchPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const { agencyId } = user;
  const rows = await rentRows(agencyId);
  const [waiting, placed, tenancies] = await Promise.all([
    unplaced(agencyId, rows),
    prisma.bankPayment.findMany({ where: { agencyId, accountId: { not: null }, OR: [{ status: "MATCHED", tenancyId: { not: null } }, { status: "IGNORED" }] }, include: { tenancy: { select: { id: true, tenants: true, property: { select: { address: true } } } } }, orderBy: [{ receivedOn: "desc" }, { id: "asc" }], take: 50 }),
    prisma.tenancy.findMany({ where: { agencyId }, select: { id: true, tenants: true, property: { select: { address: true } } }, orderBy: { property: { address: "asc" } } }),
  ]);
  const called = new Map(tenancies.map((t) => [t.id, `${street(t.property.address)}, ${t.tenants}`]));
  const line = (p: { payer: string; reference: string }) => <p className="break-words text-sm text-slate-500">{[p.payer, p.reference].filter(Boolean).join(" · ") || "No details from the bank"}</p>;
  return (
    <>
      <PageTitle title="To match." subtitle={waiting.length ? `${waiting.length} waiting.` : "All done."} description="Swarmp matches a payment by itself when the amount is right and the name, address or payer fits one tenancy. It leaves the rest to you." />
      <Said {...(await searchParams)} />
      <div className="space-y-4 lg:space-y-6">
        {waiting.length ? (
          <section className={panel}>
            <ul>
              {waiting.map((p) => (
                <li key={p.id} className="border-t border-slate-200 py-4 first:border-t-0 first:pt-0">
                  <p className="tabular text-[15px] font-medium">{poundsLabel(p.amountPence)} <span className="font-normal text-slate-500">on {dayLabel(p.receivedOn)}</span></p>
                  {line(p)}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {p.suggestions.slice(0, 3).map((s) => (
                      <form key={s.tenancyId} action={placePaymentAction}>
                        <input type="hidden" name="paymentId" value={p.id} />
                        <button name="to" value={s.tenancyId} className={`${subtleButtonClass} max-w-full py-2`}><span className="truncate">{called.get(s.tenancyId)}</span><span className="font-normal text-slate-500">{s.why.join(", ").toLowerCase()}</span></button>
                      </form>
                    ))}
                  </div>
                  <form action={placePaymentAction} className="mt-2 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="paymentId" value={p.id} />
                    <select name="to" defaultValue="" aria-label={`Whose is ${poundsLabel(p.amountPence)}?`} className={`${inputClass} w-auto max-w-full py-2`}>
                      <option value="">{p.suggestions.length ? "Someone else" : "Choose a tenancy"}</option>
                      {tenancies.map((t) => <option key={t.id} value={t.id}>{called.get(t.id)}</option>)}
                      <option value="ignore">It isn&apos;t rent</option>
                    </select>
                    <button className={`${subtleButtonClass} py-2`}>Save</button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        ) : <EmptyState icon={CircleCheck} title="Nothing to match" description="Every payment Tenurage has read has been placed." />}
        {placed.length ? (
          <section className={panel}>
            <h2 className={h2}>Latest matches</h2>
            <ul className="mt-1">
              {placed.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t border-slate-200 py-3.5 first:border-t-0">
                  <div className="min-w-0">
                    <p className="tabular text-[15px]"><span className="font-medium">{poundsLabel(p.amountPence)}</span> {p.tenancy ? <Link href={`/payments/${p.tenancy.id}`} className="hover:underline">{called.get(p.tenancy.id)}</Link> : "Not rent"}</p>
                    {line(p)}
                    <p className="text-sm text-slate-500">{dayLabel(day(p.receivedOn)!)}, by {p.matchedBy}</p>
                  </div>
                  <form action={placePaymentAction}><input type="hidden" name="paymentId" value={p.id} /><button name="to" value="undo" className={quiet}>Undo</button></form>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
