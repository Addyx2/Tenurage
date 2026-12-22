import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Sparkles } from "lucide-react";

import { ContactButtons } from "@/components/people";
import { Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rolesOf } from "@/lib/directory/match";
import { directory } from "@/lib/directory/people";
import { displayPhone, isUkMobile, toE164 } from "@/lib/integrations/phone";
import { OPT_WORD, smsSender, stoppedTextsAt } from "@/lib/linkbot/sms";
import { linesOf } from "@/lib/live/think";
import { draftState } from "@/lib/reception/draft";
import { pickOf, sourceLabel } from "@/lib/reception/enquiries";
import { talkState } from "@/lib/reception/state";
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
    prisma.enquiry.findFirst({ where: { id, agencyId: user.agencyId }, include: { applicant: true, property: true, assignee: true, liveCalls: { orderBy: { createdAt: "asc" } } } }),
    prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  if (!e) notFound();
  // What was made of it in Maintenance or Disposition, or a way to start.
  const [repair, deal] = await Promise.all([
    prisma.repair.findFirst({ where: { agencyId: user.agencyId, enquiryId: e.id }, select: { id: true } }),
    prisma.deal.findFirst({ where: { agencyId: user.agencyId, enquiryId: e.id }, select: { id: true } }),
  ]);
  // Who they are to the agency already: a tenant, a landlord, someone who has asked before.
  const known = (await directory(user.agencyId)).find((p) => p.held.some((h) => (e.applicantId ? h.type === "applicant" && h.id === e.applicantId : e.contactId ? h.type === "contact" && h.id === e.contactId : (!!e.phone && h.phone === e.phone) || (!!e.email && h.email?.toLowerCase() === e.email.toLowerCase()))));
  // A tenant's message that triage couldn't place is often something to fix.
  const tenant = !!known?.held.some((h) => h.type === "tenancy");
  const next = repair ? { href: `/maintenance/${repair.id}`, label: "Open the repair" } : deal ? { href: `/disposition/${deal.id}`, label: "Open the offer" } : e.kind === "repair" || (e.kind === "other" && tenant) ? { href: `/maintenance/new?enquiry=${e.id}`, label: "Log the repair" } : e.kind === "offer" ? { href: `/disposition/new?enquiry=${e.id}`, label: "Record the offer" } : null;
  const ai = aiAvailable();
  const draft = draftState(e);
  const { pick, reason } = pickOf(e);
  const phone = toE164(e.phone);
  const stopped = phone ? await stoppedTextsAt(user.agencyId, phone) : null;
  const open = e.status !== "DONE";
  const talk = talkState(e);
  const canTalk = ai && !!phone && isUkMobile(phone) && !stopped && !!(await smsSender(user.agencyId));
  // Their texts since they got in touch, once there's been an answer.
  const texts = phone ? await prisma.smsMessage.findMany({ where: { agencyId: user.agencyId, phone, userId: null, createdAt: { gte: new Date(e.createdAt.getTime() - 60_000), ...(e.doneAt ? { lte: new Date(e.doneAt.getTime() + 60_000) } : {}) }, OR: [{ code: null }, { code: { not: OPT_WORD } }] }, orderBy: { createdAt: "desc" }, take: 40 }) : [];
  const conversation = e.auto && texts.some((t) => t.direction === "OUT") ? texts.reverse() : [];
  const said = e.liveCalls.flatMap(linesOf);
  const has = said.length && e.status === "AI" ? "On the phone now" : e.status === "NEW" ? "To triage" : e.status === "AI" ? `With ${ASSISTANT}` : e.status === "TEAM" ? `With ${e.assignee ? `${e.assignee.firstName} ${e.assignee.lastName}` : TEAMLINE}` : e.outcome ? "Booked" : said.length ? "Dealt with on the phone" : e.repliedAt || e.auto ? "Replied" : "Done";

  return (
    <div className="pt-4 md:pt-8">
      {open && (draft === "DRAFTING" || talk?.busy) ? <Refresh /> : null}
      <Link href="/reception" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Reception</Link>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5 md:mb-8">
        <div className="min-w-0">
          <h1 className="headline break-words text-3xl md:text-[44px]">{nameOf(e)}</h1>
          <p className="mt-1 text-[15px] text-slate-500">{sourceLabel(e.source)} · {when.format(e.createdAt)}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {e.urgent ? <Badge tone="red">Urgent</Badge> : null}
            <Badge tone="slate">{KIND_LABEL[e.kind as Kind] ?? "General"}</Badge>
            <Badge tone={open ? "blue" : "green"}>{has}</Badge>
            {talk ? <Badge tone={talk.tone}>{talk.label}</Badge> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {e.phone ? <ContactButtons push={e.applicant ? `applicant:${e.applicant.id}` : e.contactId ? `contact:${e.contactId}` : `phone:${e.phone}`} phone={e.phone} name={nameOf(e)} /> : null}
          {next ? <Link href={next.href} className={buttonClass}>{next.label}</Link> : null}
          <form action={setDoneAction}><input type="hidden" name="enquiryId" value={e.id} /><button name="done" value={open ? "1" : "0"} className={subtleButtonClass}>{open ? <><Check className="h-4 w-4" /> Mark done</> : "Open again"}</button></form>
        </div>
      </header>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-3 lg:gap-6">
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          <section className={panel}>
            <h2 className={h2}>{said.length ? "What the call was about" : "What they said"}</h2>
            <p className="mt-3 whitespace-pre-line break-words text-[15px]">{e.message}</p>
          </section>
          {e.outcome ? (
            <section className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
              <div><h2 className={h2}>Booked by {ASSISTANT}</h2><p className="mt-1 text-[15px]">{e.outcome}</p></div>
              {e.outcomeHref ? <Link href={e.outcomeHref} className={subtleButtonClass}>Open it</Link> : null}
            </section>
          ) : null}
          {said.length ? (
            <section className={panel}>
              <h2 className={h2}>The call</h2>
              <p className="mt-1 text-sm text-slate-500">Written down by AI as they spoke, so some words may be wrong.</p>
              <ol className="mt-4 space-y-3">
                {said.map((l, i) => (
                  <li key={i} className={l.who === "swarmp" ? "ml-auto max-w-[85%] text-right" : "max-w-[85%]"}>
                    <p className={`inline-block break-words rounded-2xl px-4 py-2.5 text-left text-[15px] ${l.who === "swarmp" ? "bg-slate-900 text-white" : "bg-slate-100"}`}><span className="sr-only">{l.who === "swarmp" ? ASSISTANT : nameOf(e)}: </span>{l.text.trim()}</p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {conversation.length ? (
            <section className={panel}>
              <h2 className={h2}>Conversation</h2>
              <ol className="mt-4 space-y-3">
                {conversation.map((t) => (
                  <li key={t.id} className={t.direction === "OUT" ? "ml-auto max-w-[85%] text-right" : "max-w-[85%]"}>
                    <p className={`inline-block whitespace-pre-line break-words rounded-2xl px-4 py-2.5 text-left text-[15px] ${t.direction === "OUT" ? "bg-slate-900 text-white" : "bg-slate-100"}`}>{t.body}</p>
                    <p className="mt-1 text-xs text-slate-500">{t.direction === "OUT" ? (t.sentById ? "The office" : ASSISTANT) : nameOf(e)} · {when.format(t.createdAt)}{t.status === "FAILED" ? " · Not sent" : ""}</p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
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
              {talk ? <p className="mb-3 mt-1 text-sm text-slate-500">{ASSISTANT} is handling this one. If you reply yourself, it stops.</p> : null}
              {draft === "DRAFTING" ? (
                <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-600"><Sparkles className="h-4 w-4 animate-pulse text-ai-500" /> {ASSISTANT} is drafting a reply…</p>
              ) : (
                <>
                  {talk ? null : <p className="mb-3 mt-1 text-sm text-slate-500">{draft === "READY" && e.status === "AI" ? `${ASSISTANT} drafted this. Check it before it goes.` : draft === "FAILED" ? `${ASSISTANT} couldn't draft this one. Write it yourself, or ask again.` : "Nothing is sent until you press send."}</p>}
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
              {e.status === "TEAM" && e.auto && e.pickReason ? <p className="mt-1 text-sm text-slate-500">{e.pickReason}.</p> : null}
              {ai && draft !== "DRAFTING" ? (
                <form action={routeAction} className="mt-4">
                  <input type="hidden" name="enquiryId" value={e.id} />
                  {canTalk && !talk && !e.outcome ? <button name="to" value="TALK" className={`${subtleButtonClass} mb-2 w-full`}><Sparkles className="h-4 w-4 text-ai-500" /> Let {ASSISTANT} answer it</button> : null}
                  <button name="to" value="AI" className={`${subtleButtonClass} w-full`}>{e.status === "AI" && !talk ? "Draft it again" : `Ask ${ASSISTANT} for a draft`}</button>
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
              {known ? <div><dt className="text-slate-500">Directory</dt><dd><Link href={`/directory/${known.key}`} className="font-medium hover:underline">{known.name || "No name yet"}</Link><span className="block text-slate-500">{rolesOf(known)}</span></dd></div> : null}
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
