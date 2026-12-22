import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CALENDAR_KINDS, calendarItems, type CalendarItem, type CalendarKind } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { addMonth, isDay, monthGrid, monthOf } from "@/lib/month";
import { addDays, londonDay, londonTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { ViewingDetail } from "./ViewingDetail";

export const metadata = { title: "Calendar" };
export const dynamic = "force-dynamic";

const TZ = "Europe/London";
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const monthName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
const dayName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const KINDS = Object.keys(CALENDAR_KINDS) as CalendarKind[];
/** As many as fit in a day's square. */
const IN_SQUARE = 3;

/** A month of everything dated, and one day of it in full. */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ day?: string; show?: string; done?: string; error?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = londonDay();
  const day = isDay(sp.day) ? sp.day : today;
  const show = KINDS.find((k) => k === sp.show) ?? null;
  const month = monthOf(day);
  const days = monthGrid(month);
  const now = new Date();
  const agencyId = user.agencyId;
  const past = { agencyId, status: "BOOKED", endAt: { lt: now } };
  const [all, dayViewings, unmarked, oldest] = await Promise.all([
    calendarItems(agencyId, londonTime(days[0]!)!, londonTime(addDays(days.at(-1)!, 1))!),
    prisma.viewing.findMany({ where: { agencyId, startAt: { gte: londonTime(day)!, lt: londonTime(addDays(day, 1))! } }, include: { property: true, applicant: true } }),
    prisma.viewing.count({ where: past }),
    prisma.viewing.findFirst({ where: past, orderBy: { startAt: "asc" }, select: { startAt: true } }),
  ]);
  const free = await prisma.viewing.findMany({ where: { agencyId, status: "OPEN", startAt: { gt: now }, propertyId: { in: dayViewings.map((v) => v.propertyId) } }, select: { id: true, startAt: true, propertyId: true }, orderBy: { startAt: "asc" } });
  const byDay = new Map<string, CalendarItem[]>();
  for (const i of all) {
    if (show && i.kind !== show) continue;
    const d = londonDay(i.at);
    byDay.set(d, [...(byDay.get(d) ?? []), i]);
  }
  const href = (d: string, kind = show) => `/calendar?day=${d}${kind ? `&show=${kind}` : ""}`;
  /** Another month opens on today if it's there, else on its first day. */
  const monthHref = (n: number) => {
    const m = addMonth(month, n);
    return href(monthOf(today) === m ? today : `${m}-01`);
  };
  const chosen = byDay.get(day) ?? [];
  const pill = (on: boolean) => cn("inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm", on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900");
  const arrow = "flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 hover:bg-slate-50";

  return (
    <>
      <PageTitle
        title="Calendar."
        subtitle={`${monthName.format(utc(`${month}-01`))}.`}
        actions={
          <Link href={`/calendar/new?day=${day}${show === "viewing" ? "&kind=viewing" : ""}`} className={buttonClass}><Plus className="h-4 w-4" /> Add</Link>
        }
      />
      {sp.error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{sp.error}</p> : null}
      {sp.done ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{sp.done}</p> : null}
      {oldest ? <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{unmarked === 1 ? "1 viewing has" : `${unmarked} viewings have`} finished without anyone saying how {unmarked === 1 ? "it" : "they"} went. {londonDay(oldest.startAt) === day ? "Mark it on this day's list." : <Link href={href(londonDay(oldest.startAt), "viewing")} className="font-medium underline">Go to the oldest</Link>}</p> : null}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Show" className="flex flex-wrap gap-1.5">
          <Link href={href(day, null)} aria-current={!show ? "page" : undefined} className={pill(!show)}>Everything</Link>
          {KINDS.map((k) => <Link key={k} href={href(day, k)} aria-current={show === k ? "page" : undefined} className={pill(show === k)}><span className={cn("h-2 w-2 rounded-full", CALENDAR_KINDS[k].dot, show === k && "ring-1 ring-white")} />{CALENDAR_KINDS[k].label}</Link>)}
        </nav>
        <div className="flex items-center gap-1.5">
          <Link href={monthHref(-1)} aria-label="Previous month" className={arrow}><ChevronLeft className="h-4 w-4" /></Link>
          <Link href={href(today)} className="rounded-full border border-slate-200 px-3.5 py-1.5 text-sm font-medium hover:bg-slate-50">Today</Link>
          <Link href={monthHref(1)} aria-label="Next month" className={arrow}><ChevronRight className="h-4 w-4" /></Link>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_320px] xl:gap-6">
        <section aria-label="Month" className="overflow-hidden rounded-card border border-line bg-white">
          <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-medium text-slate-500 md:text-left" aria-hidden="true">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="py-2 md:px-2.5">{d}</span>)}
          </div>
          <ol className="grid grid-cols-7 gap-px bg-slate-200">
            {days.map((d) => {
              const items = byDay.get(d) ?? [];
              const label = `${dayName.format(utc(d))}, ${items.length === 0 ? "nothing" : `${items.length} item${items.length === 1 ? "" : "s"}`}`;
              return (
                <li key={d} className={cn("relative min-h-14 min-w-0 p-1 md:min-h-28 md:p-2", monthOf(d) === month ? "bg-white" : "bg-slate-50", d === day && "z-10 ring-2 ring-inset ring-slate-900")}>
                  <Link href={href(d)} scroll={false} aria-label={label} aria-current={d === day ? "date" : undefined} className="flex justify-center after:absolute after:inset-0 md:justify-start">
                    <span className={cn("tabular flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs", d === today ? "bg-slate-900 font-semibold text-white" : monthOf(d) === month ? "text-slate-900" : "text-slate-500")}>{Number(d.slice(8))}</span>
                  </Link>
                  <span className="mt-1 flex justify-center gap-1 md:hidden" aria-hidden="true">{[...new Set(items.map((i) => i.kind))].map((k) => <i key={k} className={cn("h-1.5 w-1.5 rounded-full", CALENDAR_KINDS[k].dot)} />)}</span>
                  <ul className="mt-1 hidden space-y-0.5 md:block" aria-hidden="true">
                    {items.slice(0, items.length > IN_SQUARE ? IN_SQUARE - 1 : IN_SQUARE).map((i) => (
                      <li key={i.key} className="flex items-center gap-1.5 text-xs">
                        <i className={cn("h-1.5 w-1.5 shrink-0 rounded-full", CALENDAR_KINDS[i.kind].dot)} />
                        <span className="truncate">{i.allDay ? null : <span className="tabular text-slate-500">{hm.format(i.at)} </span>}{i.title}</span>
                      </li>
                    ))}
                    {items.length > IN_SQUARE ? <li className="pl-3 text-xs text-slate-500">{items.length - IN_SQUARE + 1} more</li> : null}
                  </ul>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-label="The day" className="rounded-card border border-line bg-white p-5">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">{dayName.format(utc(day))}</h2>
          {chosen.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nothing on this day. <Link href={`/calendar/new?day=${day}${show === "viewing" ? "&kind=viewing" : ""}`} className="font-medium text-slate-900 underline">Add something</Link></p> : (
            <ul className="mt-2">
              {chosen.map((i) => {
                const viewing = i.kind === "viewing" ? dayViewings.find((v) => i.key === `viewing-${v.id}`) : undefined;
                return (
                <li key={i.key} className="flex gap-3 border-t border-slate-100 py-3 first:border-t-0">
                  <i className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", CALENDAR_KINDS[i.kind].dot)} title={CALENDAR_KINDS[i.kind].label} />
                  <div className="min-w-0">
                    <p className="tabular text-xs text-slate-500">{i.allDay ? "All day" : `${hm.format(i.at)}${i.end ? ` to ${hm.format(i.end)}` : ""}`}</p>
                    <Link href={i.href} className="block text-[15px] font-medium hover:underline">{i.title}</Link>
                    {viewing ? <ViewingDetail v={viewing} free={free.filter((f) => f.propertyId === viewing.propertyId)} back={href(day)} /> : i.detail ? <p className="text-sm text-slate-500">{i.detail}</p> : null}
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
