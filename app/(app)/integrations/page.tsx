import { ExternalLink, RefreshCw } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Badge, buttonClass, Card, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import type { ReapitConfig } from "@/lib/integrations/reapit";
import { appReady, setupOf } from "@/lib/apps/oauth";
import { accountsOf, canReadMail } from "@/lib/apps/store";
import { configOf, getIntegration } from "@/lib/integrations/store";

import { connectReapitAction, disconnectAction, dropAppAction, syncReapitAction } from "./actions";

export const metadata = { title: "Integrations" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500";

const APPS = [{ provider: "google", title: "Gmail and Google Calendar" }, { provider: "microsoft", title: "Outlook email and calendar" }] as const;

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ error?: string; synced?: string; disconnected?: string; connected?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const admin = user.role === "ADMIN";
  const [reapit, accounts] = await Promise.all([getIntegration(user.agencyId, "reapit"), accountsOf(user)]);
  const rc = configOf<ReapitConfig>(reapit);
  const [sp1, sp2, sp3] = (sp.synced ?? "").split(".").map(Number);

  return (
    <>
      <PageTitle title="Integrations" description="Connect Tenurage to the systems your agency already uses, and to the rest of Aultrum." />
      {sp.error ? <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{sp.error}</p> : null}
      {sp.synced ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Reapit synced: {sp1} properties and {sp2} applicants.{sp3 ? ` ${sp3} records were skipped because they were missing a price, address, status or name Tenurage needs.` : ""}</p> : null}
      {sp.disconnected ? <p className="mb-4 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">Disconnected. Anything already in Tenurage stays.</p> : null}

      {sp.connected ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{sp.connected} connected. Ask {ASSISTANT} to send an email or check your calendar.</p> : null}

      <section className="mb-10">
        <h2 className="text-base font-semibold text-slate-900">Your email and calendar</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">Connect your own account and {ASSISTANT} can work in it for you. Only you can use it, and nothing is sent or added until you approve it.</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          {APPS.map(({ provider, title }) => {
            const a = accounts.find((x) => x.provider === provider);
            const { name } = setupOf(provider);
            const ready = appReady(provider);
            return (
              <Card key={provider} className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">{title}</h3>
                  {a ? <Badge tone={a.status === "CONNECTED" ? "green" : "amber"}>{a.status === "CONNECTED" ? "Connected" : "Connect again"}</Badge> : <Badge tone="slate">{ready ? "Not connected" : "Not set up yet"}</Badge>}
                </div>
                <p className="mt-1 text-sm text-slate-500">{a ? `${a.email}. ${ASSISTANT} can ${canReadMail(a) ? "read and send your email" : "send email for you, but not read it"}, and use your calendar.` : ready ? `Sign in to ${name} and choose what to allow.` : `Connecting ${name} isn't switched on in Tenurage yet.`}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {ready && a?.status !== "CONNECTED" ? <form action={`/api/apps/${provider}/start`} method="post"><button className={buttonClass}>{a ? "Connect again" : `Connect ${name}`}</button></form> : null}
                  {a ? <form action={dropAppAction}><input type="hidden" name="provider" value={provider} /><button className={subtleButtonClass}>Disconnect</button></form> : null}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Reapit</h2>
              <p className="text-sm text-slate-500">Import properties and applicants from Reapit, so Swarmp Push can match and invite them.</p>
            </div>
            {reapit ? <Badge tone={reapit.status === "ERROR" ? "red" : "green"}>{reapit.status === "ERROR" ? "Sync failed" : "Connected"}</Badge> : <Badge tone="slate">Not connected</Badge>}
          </div>

          {reapit ? (
            <div className="mt-4 space-y-3 text-sm">
              <p className="text-slate-600">Customer <span className="font-mono">{rc.customerId}</span>{reapit.lastSyncAt ? <> · last synced {when.format(reapit.lastSyncAt)} · {rc.properties ?? 0} properties, {rc.applicants ?? 0} applicants</> : null}. It syncs by itself about once a day.</p>
              {rc.leftOut ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{rc.leftOut.toLocaleString("en-GB")} {rc.leftOut === 1 ? "property was" : "properties were"} left out, because your plan has no more room. An admin can change plan in Accounts, and they come across the next time it syncs.</p> : null}
              {rc.capped ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Reapit has more than 10,000 properties or applicants, and only the first 10,000 of each come across.</p> : null}
              {reapit.lastError ? <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{reapit.lastError}</p> : null}
              <p className="text-xs text-slate-500">Tenurage reads from Reapit; it doesn&apos;t write to it yet. Bookings Swarmp Push makes stay in Tenurage, and an applicant who texted STOP stays opted out after a sync.</p>
              {admin ? (
                <div className="flex flex-wrap gap-2">
                  <form action={syncReapitAction}><button className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"><RefreshCw className="h-4 w-4" /> Sync now</button></form>
                  <form action={disconnectAction}><input type="hidden" name="provider" value="reapit" /><button className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:border-red-300 hover:text-red-700">Disconnect</button></form>
                </div>
              ) : null}
            </div>
          ) : admin ? (
            <form action={connectReapitAction} className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-slate-600">Client id<input name="clientId" required autoComplete="off" className={`${field} mt-1`} /></label>
              <label className="text-xs font-medium text-slate-600">Client secret<input name="clientSecret" type="password" required autoComplete="off" className={`${field} mt-1`} /></label>
              <label className="text-xs font-medium text-slate-600">Customer id<input name="customerId" required placeholder="SBOX for the sandbox" className={`${field} mt-1`} /></label>
              <p className="text-xs text-slate-500 sm:col-span-2">Register an app with client credentials in the Reapit Developer Portal and install it for your customer. The secret is encrypted before it&apos;s stored.</p>
              <div className="sm:text-right"><button className="rounded-full bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">Connect and sync</button></div>
            </form>
          ) : <p className="mt-4 text-sm text-slate-500">An admin can connect Reapit.</p>}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold text-slate-900">Gateway</h2><Badge tone="slate">In Aultrum Elements</Badge></div>
          <p className="mt-1 text-sm text-slate-500">One conversation layer for web chat, calls and texts. Set Gateway up in Elements to answer enquiries on your website; Swarmp Push handles texting applicants here.</p>
          <a href="https://canvas.aultrum.co.uk" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-800">Open Elements <ExternalLink className="h-3.5 w-3.5" /></a>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold text-slate-900">Aultrum ID</h2><Badge tone="amber">Coming next</Badge></div>
          <p className="mt-1 text-sm text-slate-500">One sign-in across Tenurage and the other Aultrum apps. Until it&apos;s switched on here, your team signs in with email and password.</p>
        </Card>
      </div>
    </>
  );
}
