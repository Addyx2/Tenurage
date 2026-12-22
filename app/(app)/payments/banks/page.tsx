import { redirect } from "next/navigation";
import { RefreshCw } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel } from "@/lib/compliance";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { listBanks, yapilyReady, type Bank } from "@/lib/integrations/yapily";
import { settingsOf } from "@/lib/payments/store";
import { addDays, londonDay } from "@/lib/time";

import { confirmBankAction, followAccountsAction, linkBankAction, readBanksAction, saveSettingsAction, unlinkBankAction } from "../actions";
import { h2, panel, quiet, Said } from "../parts";
import { StatementForm } from "./StatementForm";

export const metadata = { title: "Bank accounts" };
export const dynamic = "force-dynamic";

/** Where payments are read from, and how late-rent messages go. */
export default async function BanksPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const { agencyId } = user;
  const admin = user.role === "ADMIN";
  const settings = await settingsOf(agencyId);
  if (!settings) redirect("/payments");
  const on = yapilyReady();
  let banks: Bank[] | null = [];
  if (on && admin) banks = await listBanks().catch(() => null);
  const [links, own] = await Promise.all([
    prisma.bankLink.findMany({ where: { agencyId, status: { not: "PENDING" } }, include: { accounts: { orderBy: { name: "asc" } } }, orderBy: { createdAt: "asc" } }),
    prisma.bankAccount.findMany({ where: { agencyId, linkId: null }, orderBy: { name: "asc" } }),
  ]);
  const today = londonDay();
  const newest = own.map((a) => day(a.checkedTo)).filter(Boolean).sort().at(-1);
  const upTo = (d: Date | null) => (d ? `Read to the end of ${dayLabel(day(d)!)}` : "Not read yet");
  return (
    <>
      <PageTitle title="Bank accounts." description="Tenurage reads the accounts rent is paid into. It sees money coming in, and can't move any." />
      <Said {...(await searchParams)} />
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <div className="space-y-4 lg:space-y-6">
          {links.map((l) => {
            const ending = l.confirmBy && londonDay(l.confirmBy) <= addDays(today, 14);
            return (
              <section key={l.id} className={panel}>
                <div className="flex flex-wrap items-center justify-between gap-3"><h2 className={h2}>{l.bankName}</h2><Badge tone={l.status === "LIVE" ? "green" : "red"}>{l.status === "LIVE" ? "Linked" : l.status === "EXPIRED" ? "Permission ended" : "Couldn't be read"}</Badge></div>
                {l.lastError ? <p className="mt-2 text-sm text-red-700">{l.lastError}</p> : null}
                {l.status === "EXPIRED" ? <p className="mt-2 text-sm text-slate-600">Link it again below and its accounts carry on where they left off.</p> : null}
                {admin ? (
                  <form action={followAccountsAction} className="mt-3 space-y-3">
                    {l.accounts.map((a) => (
                      <div key={a.id}>
                        <label htmlFor={`account-${a.id}`} className={labelClass}>{a.name}{a.last4 ? ` ending ${a.last4}` : ""}</label>
                        <select id={`account-${a.id}`} name={`account-${a.id}`} defaultValue={a.followed ? "yes" : "no"} className={`mt-1 ${inputClass}`}>
                          <option value="no">No rent comes in here</option>
                          <option value="yes">Rent comes in here</option>
                          {a.checkedTo ? null : own.map((o) => <option key={o.id} value={`same-${o.id}`}>Rent comes in here. It&apos;s the account I uploaded as {o.name}</option>)}
                        </select>
                        <p className="mt-1 text-xs text-slate-500">{a.followed ? upTo(a.checkedTo) : "Not read"}</p>
                      </div>
                    ))}
                    <button className={subtleButtonClass}>Save and read the bank</button>
                  </form>
                ) : <ul className="mt-3 space-y-1 text-sm">{l.accounts.filter((a) => a.followed).map((a) => <li key={a.id}>{a.name} <span className="text-slate-500">{upTo(a.checkedTo)}</span></li>)}</ul>}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
                  <form action={readBanksAction}><button className={subtleButtonClass}><RefreshCw className="h-4 w-4" /> Read it now</button></form>
                  {admin && ending ? <form action={confirmBankAction}><input type="hidden" name="linkId" value={l.id} /><button className={buttonClass}>Keep it linked</button></form> : null}
                  {admin ? <form action={unlinkBankAction}><input type="hidden" name="linkId" value={l.id} /><button className="px-2 py-2 text-sm text-slate-500 hover:text-red-700">Unlink</button></form> : null}
                </div>
                {l.confirmBy ? <p className={`mt-2 text-xs ${ending ? "text-amber-800" : "text-slate-500"}`}>UK rules ask you to confirm every 90 days that you still want this. Next by {dayLabel(londonDay(l.confirmBy))}.</p> : null}
              </section>
            );
          })}

          <section className={panel}>
            <h2 className={h2}>Link your bank</h2>
            {!on ? <p className="mt-2 text-sm text-slate-600">Linking a bank isn&apos;t ready yet. Until it is, upload statements instead. Everything else works the same.</p> : !admin ? <p className="mt-2 text-sm text-slate-600">An admin at your agency can link a bank.</p> : !banks ? <p className="mt-2 text-sm text-red-700">The list of banks didn&apos;t load. Reload the page to try again.</p> : (
              <form action={linkBankAction} className="mt-3 space-y-3">
                <label htmlFor="bankId" className={labelClass}>Bank</label>
                <select id="bankId" name="bankId" required defaultValue="" className={inputClass}><option value="" disabled>Choose your bank</option>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                <p className="text-sm text-slate-500">Tenurage uses Yapily Connect, which the Financial Conduct Authority regulates, to ask your bank for your list of accounts and their payments. Your bank will show Yapily Connect&apos;s name. You sign in on your bank&apos;s own page, so we never see your password, and you can unlink at any time.</p>
                <button className={buttonClass}>Go to your bank</button>
              </form>
            )}
          </section>
        </div>

        <div className="space-y-4 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>Upload a statement</h2>
            <p className="mt-1 text-sm text-slate-500">Download one from your bank as CSV. The more often you do it, the sooner late rent shows.</p>
            {own.length ? <ul className="mt-3 space-y-1 text-sm">{own.map((a) => <li key={a.id}><span className="font-medium">{a.name}</span> <span className="text-slate-500">{upTo(a.checkedTo)}</span></li>)}</ul> : null}
            <StatementForm key={newest ?? ""} accounts={own.map((a) => ({ id: a.id, name: a.name }))} from={newest ? addDays(newest, 1) : day(settings.trackFrom)!} today={today} />
          </section>

          <section className={panel}>
            <h2 className={h2}>Late-rent messages</h2>
            {admin ? (
              <form action={saveSettingsAction} className="mt-3 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><label htmlFor="firstDays" className={labelClass}>First message, days late</label><input id="firstDays" name="firstDays" type="number" min={1} max={14} required defaultValue={settings.firstDays} className={`mt-1 ${inputClass}`} /></div>
                  <div><label htmlFor="secondDays" className={labelClass}>Second message, days late</label><input id="secondDays" name="secondDays" type="number" min={2} max={28} required defaultValue={settings.secondDays} className={`mt-1 ${inputClass}`} /></div>
                </div>
                <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="autoTenants" defaultChecked={settings.autoTenants} className="mt-0.5" /><span>Swarmp texts tenants by itself. <span className="text-slate-500">Off, each message waits for someone to approve it.</span></span></label>
                <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="autoLandlords" defaultChecked={settings.autoLandlords} className="mt-0.5" /><span>Swarmp texts landlords by itself. <span className="text-slate-500">When rent is late enough for a second message, and again once it&apos;s in.</span></span></label>
                <p className="text-sm text-slate-500">After 14 days, someone in Teamline is asked to ring the tenant. Messages only go out between 8am and 8pm.</p>
                <button className={subtleButtonClass}>Save</button>
              </form>
            ) : <p className="mt-2 text-sm text-slate-600">Tenants get a message {settings.firstDays} and {settings.secondDays} days after rent was due. {settings.autoTenants ? "Swarmp sends them itself." : "Each one waits for someone to approve it."} An admin can change this.</p>}
          </section>
        </div>
      </div>
      {links.length === 0 ? null : <p className={quiet}>Unlinking a bank also ends its permission at the bank.</p>}
    </>
  );
}
