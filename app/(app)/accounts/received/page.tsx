import { notFound } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { confirmsPayments, referenceOf } from "@/lib/plans/paypal";
import { planOf } from "@/lib/plans/plans";

import { confirmAction, notReceivedAction } from "./actions";

export const metadata = { title: "Payments to check" };
export const dynamic = "force-dynamic";

const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(d);
const gbp = (pence: number) => `£${(pence / 100).toFixed(2)}`;

/** For whoever runs Tenurage: the payments agencies say they've sent by PayPal, to find there and confirm. */
export default async function ReceivedPage() {
  const user = await requireUser();
  if (!confirmsPayments(user)) notFound();
  const include = { agency: { select: { name: true } } };
  const [waiting, done] = await Promise.all([
    prisma.planPayment.findMany({ where: { confirmedAt: null }, orderBy: { sentAt: "asc" }, include }),
    prisma.planPayment.findMany({ where: { confirmedAt: { not: null }, pence: { gt: 0 } }, orderBy: { confirmedAt: "desc" }, take: 30, include }),
  ]);
  return (
    <>
      <PageTitle title="Payments to check." subtitle="Find each one in PayPal before you confirm it." />
      <div className="space-y-4">
        {waiting.length ? waiting.map((p) => (
          <Card key={p.id} className="flex flex-wrap items-center justify-between gap-5 p-6">
            <div className="min-w-0">
              <p className="tabular text-2xl font-medium tracking-[-0.02em] text-slate-900">{gbp(p.pence)}</p>
              <p className="mt-1 text-sm text-slate-600"><span className="font-medium text-slate-900">{p.agency.name}</span>, for {planOf(p.plan).name}{p.voucher ? `, with voucher ${p.voucher}` : ""}</p>
              <p className="tabular text-sm text-slate-500">Reference {referenceOf(p.agencyId)}, sent {when(p.sentAt)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <form action={confirmAction}><input type="hidden" name="payment" value={p.id} /><button className={buttonClass}>It&apos;s in PayPal</button></form>
              <form action={notReceivedAction}><input type="hidden" name="payment" value={p.id} /><button className={subtleButtonClass}>I can&apos;t find it</button></form>
            </div>
          </Card>
        )) : <Card className="p-6 text-sm text-slate-600">Nothing to check.</Card>}
        {done.length ? (
          <Card className="p-6">
            <h2 className="text-sm font-medium text-slate-900">Confirmed</h2>
            <ul className="mt-2 divide-y divide-slate-100 text-sm">{done.map((p) => <li key={p.id} className="flex items-baseline justify-between gap-4 py-2.5"><span className="min-w-0 text-slate-600">{p.agency.name}, {planOf(p.plan).name}, {when(p.confirmedAt!)}</span><span className="tabular font-medium text-slate-900">{gbp(p.pence)}</span></li>)}</ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}
