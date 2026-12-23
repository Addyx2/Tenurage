import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ConciergeBell, Phone, Plus, Sparkles, Users } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, EmptyState, buttonClass, subtleButtonClass } from "@/components/ui";
import { aiAvailable } from "@/lib/ai";
import { ASSISTANT, SWARMP_OFF } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { draftState } from "@/lib/reception/draft";
import { pickOf, sourceLabel } from "@/lib/reception/enquiries";
import { talkState } from "@/lib/reception/state";
import { KIND_LABEL, TEAMLINE, nameOf, type Kind } from "@/lib/reception/triage";
import { cn } from "@/lib/utils";

import { AutoSwarmp } from "./AutoSwarmp";
import { followPicksAction, routeAction } from "./actions";
import { Refresh } from "./Refresh";

export const metadata = { title: "Reception" };
export const dynamic = "force-dynamic";
/** Long enough for the assistant to finish drafting after the page has answered. */
export const maxDuration = 60;

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const include = { applicant: { select: { firstName: true, lastName: true } }, assignee: { select: { firstName: true, lastName: true } }, property: { select: { address: true } } } satisfies Prisma.EnquiryInclude;
type Row = Prisma.EnquiryGetPayload<{ include: typeof include }>;

const TABS = [
  { key: "NEW", label: "To triage" },
  { key: "AI", label: ASSISTANT },
  { key: "TEAM", label: TEAMLINE },
] as const;

export default async function ReceptionPage({ searchParams }: { searchParams: Promise<{ show?: string; error?: string }> }) {
  const user = await requireUser();
  const { show, error } = await searchParams;
  const ai = aiAvailable();
  const [open, done, doneCount, push] = await Promise.all([
    // Urgent first, then whoever has waited longest.
    prisma.enquiry.findMany({ where: { agencyId: user.agencyId, status: { not: "DONE" } }, include, orderBy: [{ urgent: "desc" }, { createdAt: "asc" }], take: 300 }),
    show === "done" ? prisma.enquiry.findMany({ where: { agencyId: user.agencyId, status: "DONE" }, include, orderBy: { doneAt: "desc" }, take: 60 }) : [],
    prisma.enquiry.count({ where: { agencyId: user.agencyId, status: "DONE" } }),
    prisma.linkbot.findUnique({ where: { agencyId: user.agencyId }, select: { reception: true, receptionNumber: true, receptionNumberStatus: true } }),
  ]);
  const auto = push?.reception === "auto";
  const by = (status: string) => open.filter((e) => e.status === status);
  const waiting = by("NEW");
  const tab = TABS.find((t) => t.key === show)?.key ?? "NEW";
  const pill = (on: boolean) => cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600");

  return (
    <>
      {open.some((e) => e.status === "AI" && (draftState(e) === "DRAFTING" || talkState(e)?.busy)) ? <Refresh /> : null}
      <PageTitle
        title="Reception."
        subtitle={waiting.length ? `${waiting.length} to triage.` : "All picked up."}
        description={ai && auto ? `${ASSISTANT} picks up new enquiries, texts people back and books viewings, visits and calls into the Calendar. Anything that needs a person goes to ${TEAMLINE}.` : `Enquiries land here. Reception suggests who should take each one: ${ASSISTANT}, which drafts a reply for you to check, or ${TEAMLINE}, your own people.`}
        actions={
          <>
            <Link href={show === "done" ? "/reception" : "/reception?show=done"} className={subtleButtonClass}>{show === "done" ? "Open enquiries" : `Done (${doneCount})`}</Link>
            <Link href="/reception/phone" className={subtleButtonClass}><Phone className="h-4 w-4" /> {push?.receptionNumberStatus === "active" && push.receptionNumber ? displayPhone(push.receptionNumber) : "Get a number"}</Link>
            <Link href="/reception/new" className={buttonClass}><Plus className="h-4 w-4" /> Add an enquiry</Link>
          </>
        }
      />
      <AutoSwarmp on={auto} ready={!!push && ai} setUp={!!push} waiting={waiting.length} />
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {!ai ? <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{SWARMP_OFF} Until it is, everything goes to {TEAMLINE}.</p> : null}

      {show === "done" ? (
        done.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{done.map((e) => <EnquiryCard key={e.id} e={e} ai={ai} auto={auto} />)}</ul> : <EmptyState icon={ConciergeBell} title="Nothing done yet" description="Enquiries that were answered or closed are kept here." />
      ) : open.length === 0 ? (
        <EmptyState icon={ConciergeBell} title="No enquiries waiting" description="Calls and texts to Reception's number land here, and texts to Swarmp Push from people you don't know yet, with anything Swarmp Push passes on. Add calls, emails and walk-ins yourself." action={<Link href="/reception/new" className={buttonClass}>Add an enquiry</Link>} />
      ) : (
        <>
          <nav aria-label="Who has it" className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden">
            {TABS.map((t) => <Link key={t.key} href={`/reception?show=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={pill(tab === t.key)}>{t.label} <span className="opacity-60">{by(t.key).length}</span></Link>)}
          </nav>
          <div className="grid items-start gap-6 lg:grid-cols-3 lg:gap-4">
            {TABS.map((t) => (
              <section key={t.key} aria-label={t.label} className={cn("min-w-0", tab !== t.key && "hidden lg:block")}>
                <div className="mb-3 flex min-h-8 items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    {t.key === "AI" ? <Sparkles className="h-4 w-4 text-ai-500" /> : t.key === "TEAM" ? <Users className="h-4 w-4 text-slate-500" /> : <ConciergeBell className="h-4 w-4 text-slate-500" />}
                    {t.label} <span className="font-normal text-slate-500">{by(t.key).length}</span>
                  </h2>
                  {t.key === "NEW" && waiting.length > 1 ? <form action={followPicksAction}><button className="rounded-full border border-slate-200 px-3 py-1.5 text-[13px] font-medium hover:bg-slate-50">Send all as suggested</button></form> : null}
                </div>
                <ul className="space-y-3">
                  {by(t.key).length === 0 ? <li className="rounded-card border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">{t.key === "NEW" ? "Nothing to triage" : "Nothing here"}</li> : null}
                  {by(t.key).map((e) => <EnquiryCard key={e.id} e={e} ai={ai} auto={auto} />)}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function EnquiryCard({ e, ai, auto }: { e: Row; ai: boolean; auto: boolean }) {
  const { pick, reason } = pickOf(e);
  const draft = draftState(e);
  const talk = talkState(e);
  const small = "rounded-full border px-3 py-1.5 text-[13px] font-medium";
  const choice = (to: "AI" | "TEAM") => cn(small, pick === to ? "border-slate-900 bg-slate-900 text-white hover:bg-black" : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50");
  return (
    <li className="relative rounded-card border border-line bg-white p-4 transition hover:shadow-card-hover">
      <div className="flex items-baseline justify-between gap-3">
        <Link href={`/reception/${e.id}`} className="min-w-0 truncate text-[15px] font-medium after:absolute after:inset-0">{nameOf(e)}</Link>
        <time dateTime={e.createdAt.toISOString()} className="shrink-0 text-xs text-slate-500">{when.format(e.createdAt)}</time>
      </div>
      <p className="mt-0.5 truncate text-xs text-slate-500">{sourceLabel(e.source)}{e.property ? ` · ${street(e.property.address)}` : ""}</p>
      <p className="mt-2.5 line-clamp-3 whitespace-pre-line break-words text-sm">{e.message}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {e.urgent ? <Badge tone="red">Urgent</Badge> : null}
        <Badge tone="slate">{KIND_LABEL[e.kind as Kind] ?? "General"}</Badge>
        {talk ? <Badge tone={talk.tone}>{talk.label}</Badge> : e.status === "AI" ? <Badge tone={draft === "READY" ? "green" : draft === "DRAFTING" ? "blue" : "amber"}>{draft === "READY" ? "Reply ready to check" : draft === "DRAFTING" ? "Drafting a reply" : "Couldn't draft"}</Badge> : null}
        {e.status === "TEAM" ? <Badge tone={e.assignee ? "blue" : "amber"}>{e.assignee ? `${e.assignee.firstName} ${e.assignee.lastName}` : "Nobody yet"}</Badge> : null}
        {e.status === "DONE" ? <Badge tone="green">{e.outcome ? "Booked" : e.repliedAt || e.auto ? "Replied" : "Done"}</Badge> : null}
      </div>
      {e.outcome ? <p className="mt-3 text-[13px] font-medium">{e.outcome}</p> : null}
      {e.status === "TEAM" && e.auto && e.pickReason ? <p className="mt-2 text-xs text-slate-500">{e.pickReason}.</p> : null}
      {e.status === "NEW" ? (
        <form action={routeAction} className="relative z-10 mt-3 border-t border-slate-100 pt-3">
          <input type="hidden" name="enquiryId" value={e.id} />
          <input type="hidden" name="from" value="board" />
          <p className="mb-2 text-xs text-slate-500">Suggests <b className="font-semibold text-slate-900">{pick === "AI" ? ASSISTANT : TEAMLINE}</b>: {reason.charAt(0).toLowerCase() + reason.slice(1)}</p>
          <div className="flex flex-wrap gap-2">
            {ai ? <button name="to" value={auto && e.phone ? "TALK" : "AI"} className={choice("AI")}>{ASSISTANT}</button> : null}
            <button name="to" value="TEAM" className={choice("TEAM")}>{TEAMLINE}</button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
