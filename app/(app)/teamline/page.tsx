import Link from "next/link";
import { MessagesSquare } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Avatar, ContactButtons } from "@/components/people";
import { Badge, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { full } from "@/lib/plans/usage";
import { TEAMLINE } from "@/lib/reception/triage";
import { teamlinePulse } from "@/lib/teamline/pulse";

import { updateMemberAction } from "./actions";
import { startChatAction } from "./chat/actions";
import { AddMemberForm } from "./AddMemberForm";
import { MemberLink } from "./MemberLink";

export const metadata = { title: TEAMLINE };
export const dynamic = "force-dynamic";

const small = "rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:border-brand-300";
const panel = "rounded-card border border-line bg-white p-5";

/** The agency's own people: everyone sees who's who and what they have on; admins manage access. */
export default async function TeamlinePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const admin = user.role === "ADMIN";
  const now = new Date();
  const [members, inbox, events, { free }, noRoom] = await Promise.all([
    prisma.user.findMany({ where: { agencyId: user.agencyId, ...(admin ? {} : { deactivatedAt: null }) }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
    prisma.inboxItem.groupBy({ by: ["userId"], where: { agencyId: user.agencyId, doneAt: null, userId: { not: null } }, _count: true }),
    prisma.calendarEvent.groupBy({ by: ["userId"], where: { agencyId: user.agencyId, userId: { not: null }, endAt: { gte: now }, startAt: { lt: new Date(now.getTime() + 7 * 86_400_000) } }, _count: true }),
    teamlinePulse(user.id, user.agencyId),
    admin ? full(user.agencyId, "people") : null,
  ]);
  const active = members.filter((m) => !m.deactivatedAt);
  const former = members.filter((m) => m.deactivatedAt);
  const inboxOf = (id: string) => inbox.find((i) => i.userId === id)?._count ?? 0;
  const eventsOf = (id: string) => events.find((e) => e.userId === id)?._count ?? 0;

  return (
    <>
      <PageTitle
        title={`${TEAMLINE}.`}
        subtitle={active.length === 1 ? "Just you so far." : `${active.length} people.`}
        description="Your agency's own staff. Reception hands them the enquiries that need a person."
        actions={admin ? <Link href="/push/settings" className={subtleButtonClass}>Set mobiles</Link> : undefined}
      />
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {free ? <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{free} {free === 1 ? "thing is" : "things are"} in the inbox with nobody on {free === 1 ? "it" : "them"} yet. <Link href="/teamline/inbox?show=free" className="font-medium underline">Open the inbox</Link></p> : null}

      <ul className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
        {active.map((m) => (
          <li key={m.id} className={`${panel} flex min-w-0 flex-col`}>
            <div className="flex items-start gap-3">
              <Avatar first={m.firstName} last={m.lastName} />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[15px] font-medium">{m.firstName} {m.lastName}{m.id === user.id ? <span className="font-normal text-slate-500"> (you)</span> : null}</h2>
                {user.agency.demoForId ? <p className="text-sm text-slate-500">Made up for the demo</p> : <a href={`mailto:${m.email}`} className="block truncate text-sm text-slate-500 hover:text-slate-900">{m.email}</a>}
                <p className="tabular text-sm text-slate-500">{m.mobile ? displayPhone(m.mobile) : "No mobile added"}</p>
              </div>
              <Badge tone={m.role === "ADMIN" ? "brand" : "neutral"}>{m.role === "ADMIN" ? "Admin" : "Negotiator"}</Badge>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-sm">
              <div><dt className="text-xs text-slate-500">In their inbox</dt><dd className="tabular font-medium">{inboxOf(m.id)}</dd></div>
              <div><dt className="text-xs text-slate-500">Appointments, next 7 days</dt><dd className="tabular font-medium">{eventsOf(m.id)}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {m.mobile && m.id !== user.id ? <ContactButtons compact push={`user:${m.id}`} phone={m.mobile} name={`${m.firstName} ${m.lastName}`} /> : null}
                {m.id !== user.id ? <form action={startChatAction}><input type="hidden" name="people" value={m.id} /><button className={`${subtleButtonClass} h-9 px-3.5 py-0 text-[13px]`}><MessagesSquare className="h-4 w-4" /> Message</button></form> : null}
              </div>
              {admin && m.id !== user.id ? (
                <details className="text-sm">
                  <summary className="cursor-pointer py-2 text-right text-xs text-slate-500 hover:text-slate-900">Manage access</summary>
                  <div className="mt-2 flex flex-wrap items-start justify-end gap-1.5">
                    <MemberLink id={m.id} />
                    <form action={updateMemberAction} className="flex gap-1.5">
                      <input type="hidden" name="recordId" value={m.id} />
                      <button name="op" value={m.role === "ADMIN" ? "NEGOTIATOR" : "ADMIN"} className={small}>Make {m.role === "ADMIN" ? "negotiator" : "admin"}</button>
                      <button name="op" value="deactivate" className={`${small} hover:border-red-300 hover:text-red-700`}>Deactivate</button>
                    </form>
                  </div>
                </details>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {admin ? (
        <section className={`${panel} mt-6`}>
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Add someone</h2>
          <p className="mb-4 text-sm text-slate-500">Admins manage settings, {TEAMLINE} and integrations. Negotiators do everything else.</p>
          {noRoom ? <p className="text-sm">{noRoom} <Link href="/accounts/billing" className="font-medium underline">Change plan</Link></p> : <AddMemberForm />}
        </section>
      ) : null}
      {former.length ? (
        <section className={`${panel} mt-4`}>
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Can&apos;t sign in any more</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {former.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate">{m.firstName} {m.lastName} <span className="text-slate-500">{m.email}</span></span>
                <form action={updateMemberAction}><input type="hidden" name="recordId" value={m.id} /><button name="op" value="reactivate" className={small}>Reactivate</button></form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
