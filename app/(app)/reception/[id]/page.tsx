import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Sparkles } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone, toE164 } from "@/lib/integrations/phone";
import { stoppedTextsAt } from "@/lib/linkbot/sms";
import { draftState } from "@/lib/reception/draft";
import { pickOf, sourceLabel } from "@/lib/reception/enquiries";
import { KIND_LABEL, TEAMLINE, nameOf, type Kind } from "@/lib/reception/triage";

import { deleteEnquiryAction, routeAction, setDoneAction } from "../actions";
import { Refresh } from "../Refresh";
import { ReplyForm } from "../ReplyForm";

export const metadata = { title: "Enquiry" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const panel = "rounded-card border border-line bg-white p-5 md:p-7";
const h2 = "text-lg font-semibold tracking-[-0.01em]";

export default async function EnquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const [e, team] = await Promise.all([
    prisma.enquiry.findFirst({ where: { id, agencyId: user.agencyId }, include: { applicant: true, property: true, assignee: true } }),
    prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  if (!e) notFound();
  // What was made of it in Maintenance or Disposition, or a way to start.
  const [repair, deal] = await Promise.all([
    prisma.repair.findFirst({ where: { agencyId: user.agencyId, enquiryId: e.id }, select: { id: true } }),
    prisma.deal.findFirst({ where: { agencyId: user.agencyId, enquiryId: e.id }, select: { id: true } }),
  ]);
  const next = repair ? { href: `/maintenance/${repair.id}`, label: "Open the repair" } : deal ? { href: `/disposition/${deal.id}`, label: "Open the offer" } : e.kind === "repair" ? { href: `/maintenance/new?enquiry=${e.id}`, label: "Log the repair" } : e.kind === "offer" ? { href: `/disposition/new?enquiry=${e.id}`, label: "Record the offer" } : null;
  const ai = aiAvailable();
  const draft = draftState(e);
  const { pick, reason } = pickOf(e);
  const phone = toE164(e.phone);
  const stopped = phone ? await stoppedTextsAt(user.agencyId, phone) : null;
  const open = e.status !== "DONE";
  const has = e.status === "NEW" ? "To triage" : e.status === "AI" ? `With ${ASSISTANT}` : e.status === "TEAM" ? `With ${e.assignee ? `${e.assignee.firstName} ${e.assignee.lastName}` : TEAMLINE}` : e.repliedAt ? "Replied" : "Done";

  return (
    <div className="pt-4 md:pt-8">
      {open && draft === "DRAFTING" ? <Refresh /> : null}
      <Link href="/reception" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Reception</Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{nameOf(e)}</h1>
          <p className="mt-1 text-[15px] text-slate-500">{sourceLabel(e.source)} · {when.format(e.createdAt)}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {e.urgent ? <Badge tone="red">Urgent</Badge> : null}
            <Badge tone="slate">{KIND_LABEL[e.kind as Kind] ?? "General"}</Badge>
            <Badge tone={open ? "blue" : "green"}>{has}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {e.phone ? <ContactButtons push={e.applicant ? `applicant:${e.applicant.id}` : `phone:${e.phone}`} phone={e.phone} name={nameOf(e)} /> : null}
          {next ? <Link href={next.href} className={buttonClass}>{next.label}</Link> : null}
          <form action={setDoneAction}><input type="hidden" name="enquiryId" value={e.id} /><button name="done" value={open ? "1" : "0"} className={subtleButtonClass}>{open ? <><Check className="h-4 w-4" /> Mark done</> : "Open again"}</button></form>
        </div>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>What they said</h2>
            <p className="mt-3 whitespace-pre-line break-words text-[15px]">{e.message}</p>
          </section>
          {e.reply ? (
            <section className={panel}>
              <h2 className={h2}>Your reply</h2>
              <p className="mt-3 whitespace-pre-line break-words text-[15px]">{e.reply}</p>
              {e.repliedAt ? <p className="mt-2 text-xs text-slate-500">Texted {when.format(e.repliedAt)}</p> : null}
            </section>
          ) : null}
          {open ? (
            <section className={panel}>
              <h2 className={h2}>Reply</h2>
              {draft === "DRAFTING" ? (
                <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-600"><Sparkles className="h-4 w-4 animate-pulse text-ai-500" /> {ASSISTANT} is drafting a reply…</p>
              ) : (
                <>
                  <p className="mb-3 mt-1 text-sm text-slate-500">{draft === "READY" && e.status === "AI" ? `${ASSISTANT} drafted this. Check it before it goes.` : draft === "FAILED" ? `${ASSISTANT} couldn't draft this one. Write it yourself, or ask again.` : "Nothing is sent until you press send."}</p>
                  {stopped ? <p className="mb-3 text-sm text-amber-800">They texted STOP, so you can&apos;t text them.</p> : null}
                  {(phone && !stopped) || e.email ? <ReplyForm key={e.draft ?? ""} id={e.id} draft={e.draft ?? ""} canText={!!phone && !stopped} email={e.email} agency={user.agency.name} /> : !stopped ? <p className="text-sm text-slate-500">There&apos;s no number or email to reply to.</p> : null}
                </>
              )}
            </section>
          ) : null}
        </div>

        <div className="space-y-4 lg:space-y-6">
          {open ? (
            <section className={panel}>
              <h2 className={h2}>Who takes it</h2>
              {e.status === "NEW" ? <p className="mt-1 text-sm text-slate-500">Reception suggests <b className="font-semibold text-slate-900">{pick === "AI" ? ASSISTANT : TEAMLINE}</b>: {reason.charAt(0).toLowerCase() + reason.slice(1)}.</p> : null}
              {ai && draft !== "DRAFTING" ? (
                <form action={routeAction} className="mt-4">
                  <input type="hidden" name="enquiryId" value={e.id} />
                  <button name="to" value="AI" className={`${subtleButtonClass} w-full`}><Sparkles className="h-4 w-4 text-ai-500" /> {e.status === "AI" ? "Draft it again" : `Give to ${ASSISTANT}`}</button>
                </form>
              ) : null}
              <form action={routeAction} className="mt-4 space-y-2">
                <input type="hidden" name="enquiryId" value={e.id} />
                <label htmlFor="assigneeId" className={labelClass}>{TEAMLINE}</label>
                <select id="assigneeId" name="assigneeId" key={e.assigneeId ?? ""} defaultValue={e.assigneeId ?? ""} className={inputClass}>
                  <option value="">Whoever&apos;s free</option>
                  {team.map((u) => <option key={u.id} value={u.id}>{u.firstName} {u.lastName}{u.id === user.id ? " (you)" : ""}</option>)}
                </select>
                <button name="to" value="TEAM" className={`${subtleButtonClass} w-full`}>{e.status === "TEAM" ? "Change who has it" : `Give to ${TEAMLINE}`}</button>
              </form>
            </section>
          ) : null}
          <section className={panel}>
            <h2 className={h2}>Details</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {e.phone ? <div><dt className="text-slate-500">Phone</dt><dd>{displayPhone(e.phone)}</dd></div> : null}
              {e.email ? <div><dt className="text-slate-500">Email</dt><dd className="break-words">{e.email}</dd></div> : null}
              {e.property ? <div><dt className="text-slate-500">Property</dt><dd><Link href={`/properties/${e.property.id}`} className="font-medium hover:underline">{e.property.address}</Link></dd></div> : null}
              <div><dt className="text-slate-500">Applicant</dt><dd>{e.applicant ? <Link href={`/applicants/${e.applicant.id}`} className="font-medium hover:underline">{e.applicant.firstName} {e.applicant.lastName}</Link> : <Link href={`/applicants/new?enquiry=${e.id}`} className="font-medium underline">Add as an applicant</Link>}</dd></div>
            </dl>
            <details className="mt-5 border-t border-slate-200 pt-4 text-sm">
              <summary className="cursor-pointer text-slate-500 hover:text-slate-900">Delete this enquiry</summary>
              <form action={deleteEnquiryAction} className="mt-3">
                <input type="hidden" name="enquiryId" value={e.id} />
                <p className="mb-3 text-slate-500">This can&apos;t be undone.</p>
                <button className="rounded-full border border-red-200 px-4 py-2 font-medium text-red-700 hover:bg-red-50">Delete</button>
              </form>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
