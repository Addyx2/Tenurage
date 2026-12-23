import { ASSISTANT } from "@/lib/assistant";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, ConciergeBell, Flame, Home, Inbox, KeyRound, MessageSquare, MessagesSquare, Plug, PoundSterling, Scale, ShieldCheck, Sparkles, Users, Wrench } from "lucide-react";

import { AskBot } from "@/components/AskBot";
import { Avatar, ContactButtons, Source } from "@/components/people";
import { PropertyCard, street } from "@/components/PropertyCard";
import { PropertyMedia } from "@/components/media";
import { requireUser } from "@/lib/auth";
import { complianceItems, countStates } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { candidates, maybeTick } from "@/lib/linkbot/campaign";
import { ownerItems } from "@/lib/legals/owners-store";
import { legalItems } from "@/lib/legals/store";
import { stageOf, targetStatus } from "@/lib/maintenance/rules";
import { money } from "@/lib/matching";
import { KIND_LABEL, nameOf, type Kind } from "@/lib/reception/triage";
import { rentRows } from "@/lib/payments/store";
import { poundsLabel } from "@/lib/pounds";
import { directionsUrl } from "@/lib/media";
import { teamlinePulse } from "@/lib/teamline/pulse";
import { statusLabel } from "@/lib/status";
import { londonDayRange } from "@/lib/time";
import { cn } from "@/lib/utils";

import { fillViewingsAction } from "../push/actions";

export const metadata = { title: "Today" };
export const dynamic = "force-dynamic";

const TZ = "Europe/London";
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const longDay = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long" });
const shortDay = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourNow = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(d));

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = (n: number, one: string, many = `${one}s`) => `${WORDS[n] ?? n} ${n === 1 ? one : many}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Now", "14 min", "18:05" (today), "Sun", or a date. */
function ago(d: Date, now: Date): string {
  const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (mins < 2) return "Now";
  if (mins < 60) return `${mins} min`;
  if (dayKey.format(d) === dayKey.format(now)) return hm.format(d);
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return shortDay.format(d);
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" }).format(d);
}

/** "Today 18:00", "Tomorrow 17:30", "Thursday 12:00". */
function whenLabel(d: Date, now: Date): string {
  const today = dayKey.format(now);
  const tomorrow = dayKey.format(new Date(now.getTime() + 86_400_000));
  const k = dayKey.format(d);
  return `${k === today ? "Today" : k === tomorrow ? "Tomorrow" : weekday.format(d)} · ${hm.format(d)}`;
}

/** Nobody new should be shown round. */
const OFF_MARKET = ["LET_AGREED", "LET", "SOLD", "WITHDRAWN"];

interface Activity {
  key: string;
  at: Date;
  who: "Swarmp Push" | typeof ASSISTANT | "Feedback" | "Office";
  title: string;
  detail?: string;
  quote?: string;
  href?: string;
}

interface Need {
  key: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  hot?: boolean;
  person?: { first: string; last: string; phone: string | null };
  icon?: React.ComponentType<{ className?: string }>;
}

export default async function TodayPage() {
  const user = await requireUser();
  await maybeTick();
  const agencyId = user.agencyId;
  const now = new Date();
  const { from: dayStart, to: dayEnd } = londonDayRange(now);
  const { to: tomorrowEnd } = londonDayRange(now, 1);
  const week = new Date(now.getTime() - 7 * 86_400_000);

  const [bot, todays, upcoming, openTomorrow, noSlots, emptySoon, unmarked, hot, unreachable, broken, pendingProposals, booked, feedback, campaigns, reminders, decided, market, enquiries, failedTexts, totals, leftBooked] = await Promise.all([
    prisma.linkbot.findUnique({ where: { agencyId } }),
    prisma.viewing.findMany({ where: { agencyId, status: "BOOKED", startAt: { gte: dayStart, lt: dayEnd } }, include: { property: true, applicant: true }, orderBy: { startAt: "asc" } }),
    prisma.viewing.findMany({ where: { agencyId, status: "BOOKED", startAt: { gte: dayEnd } }, include: { property: true, applicant: true }, orderBy: { startAt: "asc" }, take: 3 }),
    prisma.viewing.count({ where: { agencyId, status: "OPEN", startAt: { gte: dayEnd, lt: tomorrowEnd }, property: { status: { notIn: OFF_MARKET } } } }),
    prisma.property.findMany({ where: { agencyId, status: "AVAILABLE", viewings: { none: { startAt: { gt: now }, status: { in: ["OPEN", "BOOKED"] } } } }, select: { id: true, address: true } }),
    prisma.viewing.findMany({ where: { agencyId, status: "OPEN", startAt: { gt: now, lt: new Date(now.getTime() + 2 * 86_400_000) }, property: { status: { notIn: OFF_MARKET } } }, include: { property: true }, orderBy: { startAt: "asc" } }),
    prisma.viewing.count({ where: { agencyId, status: "BOOKED", endAt: { lt: new Date(now.getTime() - 2 * 3_600_000) } } }),
    prisma.viewing.findMany({ where: { agencyId, interest: { gte: 4 }, updatedAt: { gte: week } }, include: { applicant: true, property: true }, orderBy: { updatedAt: "desc" }, take: 5 }),
    prisma.applicant.findMany({ where: { agencyId, status: "ACTIVE", OR: [{ phone: null }, { smsOptOutAt: { not: null } }] }, take: 20 }),
    prisma.integration.findMany({ where: { agencyId, status: "ERROR" } }),
    prisma.botMessage.findMany({ where: { userId: user.id, status: "pending" }, orderBy: { createdAt: "desc" }, take: 50, select: { chatId: true } }),
    prisma.viewing.findMany({ where: { agencyId, bookedAt: { gte: week }, bookedVia: { in: ["linkbot", "office"] } }, include: { property: true, applicant: true }, orderBy: { bookedAt: "desc" }, take: 6 }),
    prisma.viewing.findMany({ where: { agencyId, feedback: { not: null }, updatedAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } }, include: { property: true, applicant: true }, orderBy: { updatedAt: "desc" }, take: 4 }),
    prisma.viewingCampaign.findMany({ where: { agencyId, OR: [{ createdAt: { gte: week } }, { endedAt: { gte: week } }] }, include: { property: true }, orderBy: { updatedAt: "desc" }, take: 4 }),
    prisma.viewing.findMany({ where: { agencyId, reminderAt: { gte: new Date(now.getTime() - 2 * 86_400_000) } }, include: { property: true, applicant: true }, orderBy: { reminderAt: "desc" }, take: 3 }),
    prisma.botMessage.findMany({ where: { userId: user.id, status: { in: ["approved", "declined"] }, createdAt: { gte: week } }, orderBy: { createdAt: "desc" }, take: 3 }),
    prisma.property.findMany({
      where: { agencyId, status: "AVAILABLE" },
      include: { viewings: { where: { startAt: { gte: now }, status: { in: ["OPEN", "BOOKED"] } }, select: { status: true } }, campaigns: { where: { status: "RUNNING" }, select: { id: true } } },
      orderBy: { updatedAt: "desc" },
      take: 8,
    }),
    prisma.enquiry.findMany({ where: { agencyId, status: { not: "DONE" } }, orderBy: [{ urgent: "desc" }, { createdAt: "asc" }], take: 100, include: { applicant: { select: { firstName: true, lastName: true } } } }),
    prisma.smsMessage.count({ where: { agencyId, status: "FAILED", createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
    Promise.all([prisma.property.count({ where: { agencyId } }), prisma.applicant.count({ where: { agencyId } }), prisma.viewing.count({ where: { agencyId } }), prisma.property.count({ where: { agencyId, status: "AVAILABLE" } })]),
    // Viewings still booked at a home that's gone, except with whoever is taking it.
    prisma.viewing.findMany({ where: { agencyId, status: "BOOKED", startAt: { gt: now }, property: { status: { in: OFF_MARKET } } }, include: { applicant: true, property: { include: { deals: { where: { stage: { in: ["ACCEPTED", "COMPLETED"] } }, select: { applicantId: true } } } } }, orderBy: { startAt: "asc" }, take: 20 }),
  ]);
  const [repairs, legals, deals, asked, { unread }, rents, rentTexts, badBanks] = await Promise.all([
    prisma.repair.findMany({ where: { agencyId, status: "OPEN" }, include: { property: { select: { address: true } } }, orderBy: { createdAt: "asc" } }),
    legalItems(agencyId),
    prisma.deal.findMany({ where: { agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } }, orderBy: { offeredOn: "asc" } }),
    // Enquiries are listed on their own below.
    prisma.inboxItem.findMany({ where: { agencyId, userId: user.id, doneAt: null, kind: { not: "enquiry" } }, orderBy: [{ urgent: "desc" }, { sentAt: "asc" }], select: { title: true, urgent: true } }),
    teamlinePulse(user.id, agencyId),
    rentRows(agencyId),
    prisma.rentMessage.count({ where: { agencyId, status: "READY" } }),
    prisma.bankLink.findMany({ where: { agencyId, OR: [{ status: { in: ["EXPIRED", "ERROR"] } }, { status: "LIVE", confirmBy: { lt: new Date(now.getTime() + 7 * 86_400_000) } }] }, select: { id: true, bankName: true, status: true } }),
  ]);
  // A new agency's first steps, until each is done.
  const steps = [
    { title: "Add your properties", detail: "One at a time, from a spreadsheet, or from Reapit", href: "/import", done: totals[0] > 0 },
    { title: "Add your applicants", detail: "Swarmp Push matches them to properties", href: "/import", done: totals[1] > 0 },
    { title: "Set up Swarmp Push", detail: user.role === "ADMIN" ? "It gets a UK mobile number of its own" : "An admin at your agency does this", href: "/push/settings", done: !!bot },
    { title: "Open your first viewing slots", detail: "On a property's page, then press Fill with Swarmp Push", href: "/listings", done: totals[2] > 0 },
  ];
  const settingUp = steps.some((s) => !s.done);

  // Swarmp Push's suggestion: the first property with free slots that nobody is filling yet, and who it would text.
  const toFill = market.find((p) => p.status === "AVAILABLE" && p.campaigns.length === 0 && p.viewings.some((v) => v.status === "OPEN"));
  const pool = toFill ? await candidates(agencyId, toFill.id) : null;
  const suggestion = toFill && pool && pool.ranked.length ? { property: toFill, open: toFill.viewings.filter((v) => v.status === "OPEN").length, names: pool.ranked.slice(0, 2).map((a) => `${a.firstName} ${a.lastName}`), more: pool.ranked.length - 2 } : null;

  // Needs a person.
  const needs: Need[] = [];
  if (pendingProposals.length) needs.push({ key: "proposals", title: `${ASSISTANT} is waiting for your approval`, detail: `${count(pendingProposals.length, "change")} proposed in your conversation`, href: `/swarmp/${pendingProposals[0]!.chatId ?? ""}`, action: "Review", icon: Sparkles });
  if (asked.length) needs.push({ key: "inbox", hot: asked[0]!.urgent, title: asked.length === 1 ? asked[0]!.title : `${cap(count(asked.length, "thing"))} in your inbox`, detail: asked.length === 1 ? "In your Teamline inbox" : asked[0]!.title, href: "/teamline/inbox", action: "Open", icon: Inbox });
  if (unread) needs.push({ key: "chat", title: `${cap(count(unread, "new message"))}`, detail: "From your colleagues in Teamline", href: "/teamline/chat", action: "Read", icon: MessagesSquare });
  // Reception: what nobody has picked up, urgent or yours by name; drafts waiting to be checked together.
  const waiting = enquiries.filter((e) => e.status === "NEW" || (e.status === "TEAM" && (e.urgent || e.assigneeId === user.id)));
  for (const e of waiting.slice(0, 5)) {
    const mine = e.status === "TEAM" && e.assigneeId === user.id;
    needs.push({ key: `enq-${e.id}`, hot: e.urgent || e.kind === "offer" || e.kind === "complaint", title: `${nameOf(e)}${mine ? ", with you" : ""}: ${KIND_LABEL[e.kind as Kind]?.toLowerCase() ?? "enquiry"}`, detail: `“${e.message.slice(0, 160)}”`, href: `/reception/${e.id}`, action: "Open", icon: ConciergeBell });
  }
  if (waiting.length > 5) needs.push({ key: "enq-more", title: `${waiting.length - 5} more in Reception`, detail: "Waiting for someone to pick them up", href: "/reception", action: "Open", icon: ConciergeBell });
  const drafts = enquiries.filter((e) => e.status === "AI" && e.draftStatus === "READY").length;
  if (drafts) needs.push({ key: "drafts", title: `${ASSISTANT} drafted ${count(drafts, "reply", "replies")}`, detail: "Check and send them in Reception", href: "/reception", action: "Review", icon: Sparkles });
  const overdue = countStates(await complianceItems(agencyId)).overdue;
  if (overdue) needs.push({ key: "compliance", hot: true, title: `${cap(count(overdue, "compliance item"))} overdue`, detail: "Certificates, licences or registrations past their date", href: "/compliance", action: "See", icon: ShieldCheck });
  // Maintenance: what nobody has taken on, or is past its target. Legals and Disposition: what's late.
  const late = repairs.filter((r) => targetStatus(r).state === "overdue");
  for (const r of repairs.filter((x) => x.urgency === "EMERGENCY" && stageOf(x) === "ARRANGE").slice(0, 3)) needs.push({ key: `repair-${r.id}`, hot: true, title: `${r.title} at ${street(r.property.address)}`, detail: "An emergency repair with nobody on it", href: `/maintenance/${r.id}`, action: "Arrange", icon: Wrench });
  if (late.length) needs.push({ key: "repairs", title: `${cap(count(late.length, "repair"))} past ${late.length === 1 ? "its" : "their"} target`, detail: "Chase the contractor or book a visit", href: "/maintenance", action: "See", icon: Wrench });
  const legalLate = [...legals, ...(await ownerItems(agencyId))].filter((i) => i.status.state === "overdue").length;
  if (legalLate) needs.push({ key: "legals", hot: true, title: `${cap(count(legalLate, "legal deadline"))} missed`, detail: "Agreements, deposits, notices or other legal dates", href: "/legals", action: "See", icon: Scale });
  const lateRent = rents.filter((r) => r.status.state === "overdue");
  if (lateRent.length || rentTexts) needs.push({ key: "rent", hot: lateRent.length > 0, title: lateRent.length ? `${cap(count(lateRent.length, "tenancy", "tenancies"))} late with rent` : `${cap(count(rentTexts, "message"))} about rent to check`, detail: [lateRent.length ? `${poundsLabel(lateRent.reduce((n, r) => n + r.ledger.owedPence, 0))} owed` : null, rentTexts && lateRent.length ? `${count(rentTexts, "message")} to check` : null].filter(Boolean).join(", ") || `${ASSISTANT} wrote ${rentTexts === 1 ? "it" : "them"}`, href: "/payments", action: "See", icon: PoundSterling });
  for (const b of badBanks) needs.push({ key: `bank-${b.id}`, title: b.status === "LIVE" ? `Confirm you still want ${b.bankName} linked` : `${b.bankName} can't be read`, detail: "So Tenurage can see who has paid their rent", href: "/payments/banks", action: b.status === "LIVE" ? "Confirm" : "Fix", icon: PoundSterling });
  const untold = deals.filter((d) => !d.toldOn);
  if (untold.length) needs.push({ key: "offers", hot: true, title: `${cap(count(untold.length, "offer"))} to pass on`, detail: untold.length === 1 ? `${untold[0]!.name}, ${money(untold[0]!.amount, untold[0]!.market)}` : "Tell the sellers and landlords", href: untold.length === 1 ? `/disposition/${untold[0]!.id}` : "/disposition", action: "Open", icon: KeyRound });
  if (failedTexts) needs.push({ key: "failed-texts", title: `${cap(count(failedTexts, "text"))} didn't go through today`, detail: "They show in red in the conversation", href: "/push/texts", action: "See texts", icon: MessageSquare });
  for (const v of hot) {
    if (!v.applicant) continue;
    needs.push({ key: `hot-${v.id}`, hot: true, title: `${v.applicant.firstName} ${v.applicant.lastName} rated ${street(v.property.address)} ${v.interest}/5`, detail: v.feedback ? `“${v.feedback.slice(0, 90)}”` : "Call them about an offer", href: `/applicants/${v.applicant.id}`, action: "Open", person: { first: v.applicant.firstName, last: v.applicant.lastName, phone: v.applicant.phone } });
  }
  if (!bot && !settingUp) needs.push({ key: "bot", title: "Swarmp Push isn't set up", detail: "So nobody is texted about viewings", href: "/push/settings", action: "Set up", icon: Sparkles });
  else if (bot?.numberStatus === "failed") needs.push({ key: "number", title: "Swarmp Push's number isn't working", detail: bot.numberError ?? "It can't text until it has one", href: "/push/settings", action: "Settings", icon: Sparkles });
  // One line for the lot, so a new agency's list isn't all the same thing.
  if (noSlots.length > 2) needs.push({ key: "slots", title: `${cap(count(noSlots.length, "property", "properties"))} with no viewings to offer`, detail: "Open some slots and Swarmp Push can fill them", href: "/listings", action: "Listings", icon: Home });
  else for (const p of noSlots) needs.push({ key: `slots-${p.id}`, title: `${street(p.address)} has no viewings to offer`, detail: "Open some slots and Swarmp Push can fill them", href: `/properties/${p.id}#viewings`, action: "Open slots", icon: Home });
  const soon = new Map<string, { address: string; n: number }>();
  for (const v of emptySoon) soon.set(v.propertyId, { address: v.property.address, n: (soon.get(v.propertyId)?.n ?? 0) + 1 });
  for (const [id, s] of soon) needs.push({ key: `soon-${id}`, title: `${cap(count(s.n, "free slot"))} at ${street(s.address)}`, detail: "In the next two days", href: `/properties/${id}`, action: "Fill", icon: CalendarDays });
  for (const v of leftBooked.filter((v) => !v.property.deals.some((d) => d.applicantId && d.applicantId === v.applicantId)).slice(0, 5)) needs.push({ key: `left-${v.id}`, hot: true, title: `${street(v.property.address)} is ${v.property.status === "WITHDRAWN" ? "off the market" : statusLabel(v.property.status).toLowerCase()}, with a viewing still booked`, detail: `${v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName}, ` : ""}${whenLabel(v.startAt, now)}`, href: `/calendar?day=${dayKey.format(v.startAt)}`, action: "Move or cancel", icon: CalendarDays });
  if (unmarked) needs.push({ key: "unmarked", title: `${cap(count(unmarked, "viewing"))} not marked yet`, detail: "Did they happen, or no-show?", href: "/calendar?show=viewing", action: "Mark", icon: CalendarDays });
  for (const a of unreachable.slice(0, 3)) needs.push({ key: `reach-${a.id}`, title: `${a.firstName} ${a.lastName} can't be texted`, detail: a.smsOptOutAt ? "They texted STOP" : "No mobile, so Swarmp Push can't text them matches", href: a.smsOptOutAt ? `/applicants/${a.id}` : `/applicants/${a.id}/edit`, action: a.smsOptOutAt ? "Open" : "Add number", person: { first: a.firstName, last: a.lastName, phone: a.phone } });
  if (unreachable.length > 3) needs.push({ key: "reach-more", title: `${unreachable.length - 3} more applicants can't be texted`, detail: "No mobile, or they texted STOP", href: "/applicants", action: "Review", icon: Users });
  for (const i of broken) needs.push({ key: `int-${i.id}`, hot: true, title: `${i.provider === "reapit" ? "Reapit" : i.provider} sync failed`, detail: i.lastError ?? "Unknown error", href: "/integrations", action: "Fix", icon: Plug });

  // What happened recently: Swarmp Push, Swarmp and the office.
  const activity: Activity[] = [];
  for (const v of booked) {
    if (!v.applicant || !v.bookedAt) continue;
    activity.push({ key: `b-${v.id}`, at: v.bookedAt, who: v.bookedVia === "linkbot" ? "Swarmp Push" : "Office", title: `Booked ${v.applicant.firstName} ${v.applicant.lastName} for ${street(v.property.address)}`, detail: whenLabel(v.startAt, now), href: `/properties/${v.propertyId}` });
  }
  for (const v of feedback) {
    activity.push({ key: `f-${v.id}`, at: v.feedbackAskedAt && v.feedbackAskedAt > v.updatedAt ? v.feedbackAskedAt : v.updatedAt, who: "Feedback", title: `${v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName} · ` : ""}${street(v.property.address)}${v.interest ? ` · ${v.interest}/5` : ""}`, quote: v.feedback ?? undefined, href: v.applicant ? `/applicants/${v.applicant.id}` : `/properties/${v.propertyId}` });
  }
  for (const c of campaigns) {
    const ended = c.endedAt && c.endedAt >= week;
    const outcome = c.outcome === "filled" ? "Filled every slot" : c.outcome === "exhausted" ? "Ran out of matched applicants" : c.outcome === "expired" ? "Slots passed before they filled" : "Stopped texting";
    activity.push({ key: `c-${c.id}`, at: ended ? c.endedAt! : c.createdAt, who: "Swarmp Push", title: ended ? `${outcome} at ${street(c.property.address)}` : `Texting matched applicants for ${street(c.property.address)}`, detail: `${cap(count(c.invited, "applicant"))} invited`, href: `/properties/${c.propertyId}` });
  }
  for (const v of reminders) {
    if (!v.applicant || !v.reminderAt) continue;
    activity.push({ key: `r-${v.id}`, at: v.reminderAt, who: "Swarmp Push", title: `Reminded ${v.applicant.firstName} ${v.applicant.lastName} about ${street(v.property.address)}`, detail: whenLabel(v.startAt, now) });
  }
  for (const m of decided) activity.push({ key: `p-${m.id}`, at: m.createdAt, who: ASSISTANT, title: m.body, detail: m.status === "approved" ? "You approved it" : "You declined it", href: `/swarmp/${m.chatId ?? ""}` });
  activity.sort((a, b) => b.at.getTime() - a.at.getTime());

  // The headline: two sentences, the second in grey.
  const hour = hourNow(now);
  const greeting = `Good ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, ${user.firstName}.`;
  const later = todays.filter((v) => v.endAt > now);
  const first = later[0] ?? todays[todays.length - 1] ?? upcoming[0];
  const summary = [
    todays.length ? `${cap(count(todays.length, "viewing"))} today` : upcoming[0] ? `No viewings today; next is ${whenLabel(upcoming[0].startAt, now).replace(" · ", " at ").replace("Tomorrow", "tomorrow")}` : "No viewings booked",
    openTomorrow ? `${count(openTomorrow, "slot")} to fill tomorrow` : needs.length ? `${count(needs.length, "thing")} for you` : "nothing waiting on you",
  ].join(", ") + ".";
  const rest = todays.filter((v) => v !== first);

  return (
    <div>
      <section className="grid items-center gap-6 pb-8 pt-4 md:pt-10 2xl:grid-cols-[1fr_1.4fr] 2xl:gap-12 2xl:pb-16 2xl:pt-14">
        <div>
          <p className="mb-3 text-[13px] text-slate-500 2xl:mb-[18px]">{longDay.format(now)} · {user.agency.name}</p>
          <h1 className="headline text-[30px] sm:text-5xl xl:text-[62px]">
            {greeting} <span className="text-slate-400">{summary}</span>
          </h1>
          <AskBot placeholder={first ? `Ask ${ASSISTANT}: “Who’s viewing ${street(first.property.address)}?”` : `Ask ${ASSISTANT}: “Which properties need viewings?”`} className="mt-5" />
        </div>

        <div className="relative -mx-4 overflow-hidden p-4 md:mx-0 md:min-h-[520px] md:rounded-[28px] md:p-10">
          <div className="sky" aria-hidden="true"><i /><i /><i /></div>
          <div className="relative flex flex-col gap-3 md:block">
            {first ? (
              <article className="w-full overflow-hidden rounded-card bg-white shadow-float md:w-[340px]">
                <PropertyMedia property={first.property} className="aspect-video" />
                <div className="p-5">
                  <div className="mb-2 flex items-baseline gap-2.5">
                    <b className="tabular text-[30px] font-medium tracking-[-0.03em]">{hm.format(first.startAt)}</b>
                    <span className="text-[13px] text-slate-500">{whenLabel(first.startAt, now).split(" · ")[0]} · {Math.round((first.endAt.getTime() - first.startAt.getTime()) / 60_000)} min</span>
                  </div>
                  <h2 className="text-lg font-semibold tracking-[-0.015em]"><Link href={`/properties/${first.propertyId}`} className="hover:underline">{street(first.property.address)}</Link></h2>
                  <p className="text-sm text-slate-500">{first.property.postcode} · {first.property.bedrooms} bed {first.property.kind} · {money(first.property.price, first.property.market)}</p>
                  {first.applicant ? (
                    <Link href={`/applicants/${first.applicant.id}`} className="mt-4 flex items-center gap-3">
                      <Avatar first={first.applicant.firstName} last={first.applicant.lastName} />
                      <span><b className="block text-[15px] font-medium">{first.applicant.firstName} {first.applicant.lastName}</b><span className="text-sm text-slate-500">Applicant · booked by {first.bookedVia === "linkbot" ? "Swarmp Push" : first.bookedVia === "reapit" ? "Reapit" : "the office"}</span></span>
                    </Link>
                  ) : null}
                  <ContactButtons className="mt-4" phone={first.applicant?.phone ?? null} name={first.applicant ? `${first.applicant.firstName} ${first.applicant.lastName}` : "applicant"} directions={directionsUrl(first.property.address, first.property.postcode)} />
                </div>
              </article>
            ) : (
              <article className="w-full rounded-card bg-white p-6 shadow-float md:w-[340px]">
                <CalendarDays className="h-6 w-6 text-slate-400" />
                <h2 className="mt-3 text-lg font-semibold tracking-[-0.015em]">No viewings booked</h2>
                <p className="mt-1 text-sm text-slate-500">Open slots on a property and Swarmp Push will text matched applicants to fill them.</p>
                <Link href="/listings" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2.5 text-sm font-medium text-white">Listings <ArrowRight className="h-4 w-4" /></Link>
              </article>
            )}
            {suggestion ? (
              <article className="rounded-card bg-white p-[18px] text-sm leading-[1.45] shadow-float md:absolute md:bottom-9 md:right-8 md:w-[300px]">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ai-500"><Sparkles className="h-3.5 w-3.5" /> Swarmp Push suggests</p>
                <p>
                  <b className="font-semibold">{street(suggestion.property.address)}</b> has {count(suggestion.open, "open slot")}. {suggestion.names.join(suggestion.more > 0 ? ", " : " and ")}{suggestion.more > 0 ? ` and ${suggestion.more} more` : ""} {suggestion.names.length + Math.max(0, suggestion.more) === 1 ? "matches" : "match"}.
                </p>
                <div className="mt-4 flex gap-2">
                  <form action={fillViewingsAction}>
                    <input type="hidden" name="propertyId" value={suggestion.property.id} />
                    <button className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-black">Text them</button>
                  </form>
                  <Link href={`/properties/${suggestion.property.id}`} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50">Review</Link>
                </div>
              </article>
            ) : null}
          </div>
        </div>
      </section>

      {settingUp ? (
        <section className="mb-6 rounded-card border border-line bg-white p-5 md:p-7">
          <h2 className="mb-4 flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">Getting set up <span className="text-[13px] font-normal text-slate-500">{steps.filter((s) => s.done).length} of {steps.length} done</span></h2>
          <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title}>
                <Link href={s.href} className={cn("flex h-full gap-3 rounded-xl border border-slate-200 p-4 hover:bg-slate-50", s.done && "opacity-60")}>
                  <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold", s.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-900 text-white")}>{s.done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}</span>
                  <span><b className="block text-[15px] font-medium">{s.title}</b><span className="text-sm text-slate-500">{s.detail}</span></span>
                </Link>
              </li>
            ))}
          </ol>
          {user.role === "ADMIN" ? <p className="mt-4 text-sm text-slate-500">Rather look round first? <Link href="/demo" className="font-medium text-slate-900 underline">Open a demo</Link> full of made-up examples.</p> : null}
        </section>
      ) : null}

      {rest.length ? (
        <section className="mb-6">
          <h2 className="mb-4 flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">Also today <span className="text-[13px] font-normal text-slate-500">{rest.length}</span></h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rest.map((v) => (
              <li key={v.id} className="flex items-center gap-3 rounded-card border border-line bg-white p-3">
                <PropertyMedia property={v.property} video={false} label={false} className="aspect-square w-16 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <p className="tabular text-sm font-semibold">{hm.format(v.startAt)} <span className="font-normal text-slate-500">· {street(v.property.address)}</span></p>
                  <p className="truncate text-sm text-slate-500">{v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName}` : "Free"}</p>
                </div>
                <ContactButtons compact phone={v.applicant?.phone ?? null} name={v.applicant?.firstName ?? "applicant"} directions={directionsUrl(v.property.address, v.property.postcode)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid items-start gap-4 xl:grid-cols-[1.2fr_1fr] xl:gap-6">
        <div className="rounded-card border border-line bg-white p-5 md:p-7">
          <h2 className="mb-4 flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">Recent activity <span className="text-[13px] font-normal text-slate-500">Swarmp Push, {ASSISTANT} and the office</span></h2>
          {activity.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing yet this week. When Swarmp Push texts, books or hears back, it shows here.</p>
          ) : (
            <ul>
              {activity.slice(0, 6).map((a, i) => (
                <li key={a.key} className={cn("flex items-start gap-3.5 py-4", i === 0 ? "pt-1" : "border-t border-slate-200")}>
                  <Source who={a.who} />
                  <div className="min-w-0 flex-1">
                    {a.href ? <Link href={a.href} className="text-[15px] font-medium hover:underline">{a.title}</Link> : <b className="text-[15px] font-medium">{a.title}</b>}
                    {a.quote ? <p className="mt-1 font-serif text-[19px] leading-snug">“{a.quote}”</p> : null}
                    {a.detail ? <p className="text-sm text-slate-500">{a.detail}</p> : null}
                  </div>
                  <time dateTime={a.at.toISOString()} className="shrink-0 text-xs text-slate-500">{ago(a.at, now)}</time>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-card border border-line bg-white p-5 md:p-7">
          <h2 className="mb-4 flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">Needs a person <span className="text-[13px] font-normal text-slate-500">{needs.length}</span></h2>
          {needs.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing needs you right now.</p>
          ) : (
            <ul>
              {needs.map((n, i) => (
                <li key={n.key} className={cn("flex items-start gap-3.5 py-4", i === 0 ? "pt-1" : "border-t border-slate-200")}>
                  {n.person ? <Avatar first={n.person.first} last={n.person.last} /> : (
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">{n.icon ? <n.icon className="h-[18px] w-[18px]" /> : null}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <Link href={n.href} className="flex items-center gap-1.5 text-[15px] font-medium hover:underline">{n.hot ? <Flame className="h-4 w-4 shrink-0 text-red-500" aria-label="Urgent" /> : null}{n.title}</Link>
                    <p className="text-sm text-slate-500">{n.detail}</p>
                  </div>
                  {n.person?.phone && n.hot ? (
                    <ContactButtons compact phone={n.person.phone} name={`${n.person.first} ${n.person.last}`} />
                  ) : (
                    <Link href={n.href} className="shrink-0 whitespace-nowrap rounded-full border border-slate-200 px-3 py-1.5 text-[13px] font-medium hover:bg-slate-50">{n.action}</Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mt-8 md:mt-14">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="flex items-baseline gap-2.5 text-lg font-semibold tracking-[-0.01em]">On the market <span className="text-[13px] font-normal text-slate-500">{count(totals[3], "property", "properties")}</span></h2>
          <Link href="/listings" className="text-sm font-medium text-slate-500 hover:text-slate-900">All listings</Link>
        </div>
        {market.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing on the market. <Link href="/properties/new" className="font-medium text-slate-900 underline">Add a property</Link>.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:gap-5 lg:grid-cols-4">
            {market.map((p) => (
              <PropertyCard key={p.id} p={p} booked={p.viewings.filter((v) => v.status === "BOOKED").length} open={p.viewings.filter((v) => v.status === "OPEN").length} filling={p.campaigns.length > 0} fillAction={fillViewingsAction} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
