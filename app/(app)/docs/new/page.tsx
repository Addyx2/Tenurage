import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { SWARMP_OFF } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { draftAction } from "../actions";

export const metadata = { title: "Write a document" };
export const dynamic = "force-dynamic";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500";

export default async function NewDocPage({ searchParams }: { searchParams: Promise<{ error?: string; property?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const properties = await prisma.property.findMany({ where: { agencyId: user.agencyId, status: { notIn: ["SOLD", "LET", "WITHDRAWN"] } }, select: { id: true, address: true }, orderBy: { address: "asc" } });
  const ai = aiAvailable();
  return (
    <>
      <PageTitle title="Write a document" description="Drafted from what Tenurage already knows. Check every draft before it's used." actions={<Link href="/docs" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Docs</Link>} />
      {sp.error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{sp.error}</p> : null}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3 xl:gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">Particulars</h2>
          <p className="mt-1 text-xs text-slate-500">From the property&apos;s details. Council tax, EPC and tenure are left for you to add, never guessed.</p>
          <form action={draftAction} className="mt-3 space-y-2">
            <input type="hidden" name="kind" value="particulars" />
            <select name="propertyId" required defaultValue={sp.property ?? ""} className={field} aria-label="Property">
              <option value="" disabled>Choose a property</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
            </select>
            <button className="w-full rounded-full bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700">Draft particulars</button>
          </form>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">Viewing confirmation</h2>
          <p className="mt-1 text-xs text-slate-500">For the next booked viewing at a property.</p>
          <form action={draftAction} className="mt-3 space-y-2">
            <input type="hidden" name="kind" value="viewing_confirmation" />
            <select name="propertyId" required defaultValue="" className={field} aria-label="Property">
              <option value="" disabled>Choose a property</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
            </select>
            <button className="w-full rounded-full border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 hover:border-slate-300">Draft confirmation</button>
          </form>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">Letter</h2>
          <p className="mt-1 text-xs text-slate-500">{ai ? "Say what it's about; AI writes it from the facts you give. Not for tenancy agreements or legal notices." : `${SWARMP_OFF} It writes the letters here.`}</p>
          <form action={draftAction} className="mt-3 space-y-2">
            <input type="hidden" name="kind" value="letter" />
            <select name="propertyId" defaultValue="" className={field} aria-label="Property (optional)">
              <option value="">No property</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
            </select>
            <textarea name="brief" rows={3} required disabled={!ai} placeholder="e.g. Tell the landlord we had 6 viewings this week and two applicants are keen." className={field} />
            <button disabled={!ai} className="w-full rounded-full border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 hover:border-slate-300 disabled:opacity-50">Draft letter</button>
          </form>
        </Card>
      </div>
    </>
  );
}
