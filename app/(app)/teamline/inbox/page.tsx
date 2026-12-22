import Link from "next/link";
import { CalendarDays, Check, ConciergeBell, Inbox, KeyRound, ListTodo, Plus, Wrench } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { Badge, EmptyState, buttonClass, inputClass, labelClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fullName } from "@/lib/teamline/chat";
import { INBOX_KIND, INBOX_SOURCE, inboxFor, type InboxKind, type InboxRow, type InboxSource, type InboxView } from "@/lib/teamline/inbox";
import { teamlinePulse } from "@/lib/teamline/pulse";
import { cn } from "@/lib/utils";

import { InboxSeen } from "../Seen";
import { addToInboxAction, inboxAction } from "./actions";

export const metadata = { title: "Inbox" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ICON: Record<InboxKind, typeof Inbox> = { enquiry: ConciergeBell, viewing: CalendarDays, repair: Wrench, offer: KeyRound, task: ListTodo };
const small = "rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-medium text-slate-900 hover:bg-slate-50";
const EMPTY: Record<InboxView, [string, string]> = {
  mine: ["Nothing for you right now", "When Reception, Swarmp or a colleague gives you something to handle, it lands here."],
  free: ["Nothing waiting for someone", "Things sent to the whole office wait here until one of you takes them."],
  all: ["The whole office is clear", "Everything open, whoever has it, shows here."],
  done: ["Nothing done yet", "What you and your colleagues finish is kept here."],
};

type Person = { id: string; firstName: string; lastName: string };

/** What needs a person, wherever it came from. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ show?: string; error?: string }> }) {
  const user = await requireUser();
  const { show, error } = await searchParams;
  const view: InboxView = show === "free" || show === "all" || show === "done" ? show : "mine";
  const [items, counts, team] = await Promise.all([
    inboxFor(user, view),
    teamlinePulse(user.id, user.agencyId),
    prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
  ]);
  const views: { key: InboxView; label: string; n?: number }[] = [{ key: "mine", label: "For you", n: counts.mine }, { key: "free", label: "Nobody has it yet", n: counts.free }, { key: "all", label: "Everyone's" }, { key: "done", label: "Done" }];

  return (
    <>
      <InboxSeen ids={items.filter((i) => i.userId === user.id && !i.readAt && !i.doneAt).map((i) => i.id)} />
      <PageTitle title="Inbox." subtitle={counts.mine ? `${counts.mine} for you.` : "Nothing for you."} description="What needs a person: enquiries from Reception, bookings Swarmp makes for you, repairs, and anything a colleague asks." />
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}

      <nav aria-label="Which items" className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {views.map((v) => <Link key={v.key} href={v.key === "mine" ? "/teamline/inbox" : `/teamline/inbox?show=${v.key}`} aria-current={view === v.key ? "page" : undefined} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm", view === v.key ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600")}>{v.label}{v.n ? <span className="opacity-60"> {v.n}</span> : null}</Link>)}
      </nav>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px] lg:gap-6">
        {items.length ? (
          <ul className="min-w-0 space-y-3">{items.map((i) => <Item key={i.id} i={i} me={user.id} team={team} view={view} />)}</ul>
        ) : (
          <EmptyState icon={Inbox} title={EMPTY[view][0]} description={EMPTY[view][1]} action={view === "mine" && counts.free ? <Link href="/teamline/inbox?show=free" className={buttonClass}>See {counts.free} nobody has yet</Link> : undefined} />
        )}
        <section className="rounded-card border border-line bg-white p-5">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Ask someone to do something</h2>
          <form action={addToInboxAction} className="mt-3 space-y-3">
            <input type="hidden" name="show" value={view} />
            <div><label htmlFor="title" className={labelClass}>What needs doing</label><input id="title" name="title" required maxLength={160} placeholder="Collect the keys for Ashley Hill" className={`mt-1 ${inputClass}`} /></div>
            <div><label htmlFor="body" className={labelClass}>Anything they should know</label><textarea id="body" name="body" rows={2} maxLength={2000} className={`mt-1 ${inputClass}`} /></div>
            <div><label htmlFor="toUserId" className={labelClass}>Who for</label><Who id="toUserId" team={team} me={user.id} value="" /></div>
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="urgent" /> Urgent</label>
            <button className={buttonClass}><Plus className="h-4 w-4" /> Add to the inbox</button>
          </form>
        </section>
      </div>
    </>
  );
}

function Who({ id, team, me, value, label }: { id: string; team: Person[]; me: string; value: string; label?: string }) {
  return (
    <select id={id} name="toUserId" defaultValue={value} aria-label={label} className={`mt-1 ${inputClass}`}>
      <option value="">Whoever&apos;s free</option>
      {team.map((u) => <option key={u.id} value={u.id}>{fullName(u)}{u.id === me ? " (you)" : ""}</option>)}
    </select>
  );
}

function Item({ i, me, team, view }: { i: InboxRow; me: string; team: Person[]; view: InboxView }) {
  const Icon = ICON[i.kind as InboxKind] ?? ListTodo;
  const property = i.enquiry?.property ?? i.repair?.property;
  const sender = team.find((u) => u.id === i.sentById);
  const from = i.source === "office" && sender ? (sender.id === me ? "You" : fullName(sender)) : (INBOX_SOURCE[i.source as InboxSource] ?? "Office");
  return (
    <li className="rounded-card border border-line bg-white p-4 md:p-5">
      <div className="flex items-start gap-3.5">
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-[15px] font-medium">{i.href ? <Link href={i.href} className="hover:underline">{i.title}</Link> : i.title}</h2>
          <p className="text-xs text-slate-500"><span className={cn((i.source === "swarmp" || i.source === "push") && "font-semibold text-ai-500")}>{from}</span> · {INBOX_KIND[i.kind as InboxKind] ?? "To do"}{property ? ` · ${street(property.address)}` : ""} · <time dateTime={i.sentAt.toISOString()}>{when.format(i.sentAt)}</time></p>
          {i.enquiry ? <p className="mt-2 line-clamp-4 whitespace-pre-line break-words text-sm">“{i.enquiry.message}”</p> : null}
          {i.body ? <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-600">{i.body}</p> : null}
          <div className="mt-2.5 flex flex-wrap gap-1.5 empty:hidden">
            {i.urgent && !i.doneAt ? <Badge tone="red">Urgent</Badge> : null}
            {i.userId === me && !i.readAt && !i.doneAt ? <Badge tone="brand">New</Badge> : null}
            {i.doneAt ? <Badge tone="green">Done {when.format(i.doneAt)}{i.doneBy ? ` by ${fullName(i.doneBy)}` : ""}</Badge> : view !== "mine" ? <Badge tone={i.user ? "blue" : "amber"}>{i.user ? (i.user.id === me ? "You" : fullName(i.user)) : "Nobody yet"}</Badge> : null}
          </div>
          <div className="mt-3 flex flex-wrap items-start gap-2">
            <form action={inboxAction} className="flex flex-wrap gap-2">
              <input type="hidden" name="itemId" value={i.id} />
              <input type="hidden" name="show" value={view} />
              {i.doneAt ? <button name="op" value="reopen" className={small}>Open again</button> : (
                <>
                  {!i.userId ? <button name="op" value="take" className={cn(small, "border-slate-900 bg-slate-900 text-white hover:bg-black")}>I&apos;ll take it</button> : null}
                  <button name="op" value="done" className={cn(small, "inline-flex items-center gap-1.5")}><Check className="h-3.5 w-3.5" /> Mark done</button>
                </>
              )}
            </form>
            {i.doneAt ? null : (
              <details className="min-w-0">
                <summary className={cn(small, "w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>Pass on</summary>
                <form action={inboxAction} className="mt-2 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="itemId" value={i.id} />
                  <input type="hidden" name="show" value={view} />
                  <Who id={`to-${i.id}`} team={team} me={me} value={i.userId ?? ""} label="Pass on to" />
                  <button name="op" value="pass" className={small}>Pass it on</button>
                </form>
              </details>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
