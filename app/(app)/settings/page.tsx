import Link from "next/link";

import { PageTitle } from "@/components/PageTitle";
import { Card, subtleButtonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { TEAMLINE } from "@/lib/reception/triage";

import { saveAgencyAction } from "./actions";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

const field = "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireAdmin();
  const sp = await searchParams;

  return (
    <>
      <PageTitle title="Settings" description={`Your agency's details. Who can use Tenurage is under ${TEAMLINE}.`} actions={<Link href="/teamline" className={subtleButtonClass}>{TEAMLINE}</Link>} />
      {sp.error ? <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{sp.error}</p> : null}
      {sp.saved ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved.</p> : null}

      <div className="space-y-6">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-slate-900">Agency</h2>
          <p className="text-sm text-slate-500">Swarmp Push signs its texts and calls with this name, and puts callers through to the phone. The phone and email go on viewing confirmations.</p>
          <form action={saveAgencyAction} className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-600">Name<input name="name" required defaultValue={user.agency.name} className={field} /></label>
            <label className="text-xs font-medium text-slate-600">Office phone<input name="phone" defaultValue={user.agency.phone ?? ""} className={field} /></label>
            <label className="text-xs font-medium text-slate-600">Office email<input name="email" type="email" defaultValue={user.agency.email ?? ""} className={field} /></label>
            <div className="sm:col-span-3 sm:text-right"><button className="rounded-full bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">Save</button></div>
          </form>
        </Card>
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Demo</h2>
            <p className="text-sm text-slate-500">An agency full of made-up examples, to show someone Tenurage. It&apos;s kept apart from {user.agency.demoForId ? "your own agency" : user.agency.name}, and texts nobody.</p>
          </div>
          <Link href="/demo" className={subtleButtonClass}>{user.agency.demoForId ? "Leave or start again" : "See the demo"}</Link>
        </Card>
      </div>
    </>
  );
}
