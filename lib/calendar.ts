import { KINDS } from "@/lib/compliance";
import { complianceItems } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay, londonTime } from "@/lib/time";

// Everything with a date, for the Calendar. Each feature that has dates adds a
// source here: a kind in CALENDAR_KINDS, and a function in SOURCES that returns
// its items between two instants. The page needs no other change.

export const CALENDAR_KINDS = {
  viewing: { label: "Viewings", dot: "bg-sky-500" },
  event: { label: "Appointments", dot: "bg-slate-900" },
  compliance: { label: "Compliance", dot: "bg-amber-500" },
} as const;

export type CalendarKind = keyof typeof CALENDAR_KINDS;

export interface CalendarItem {
  /** Unique across every source. */
  key: string;
  kind: CalendarKind;
  /** For an all-day item, any time on its London day. */
  at: Date;
  end?: Date;
  allDay?: boolean;
  title: string;
  detail?: string;
  href: string;
  /** The Teamline member it's for, when it's one person's. */
  userId?: string | null;
}

type Source = (agencyId: string, from: Date, to: Date) => Promise<CalendarItem[]>;

const street = (address: string) => address.split(",")[0]!.trim();

const viewings: Source = async (agencyId, from, to) => {
  const rows = await prisma.viewing.findMany({
    where: { agencyId, startAt: { gte: from, lt: to }, status: { in: ["BOOKED", "DONE", "NO_SHOW"] } },
    include: { property: { select: { address: true } }, applicant: { select: { firstName: true, lastName: true } } },
    orderBy: { startAt: "asc" },
  });
  return rows.map((v) => ({
    key: `viewing-${v.id}`,
    kind: "viewing",
    at: v.startAt,
    end: v.endAt,
    title: `Viewing at ${street(v.property.address)}`,
    detail: [v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName}` : null, v.status === "NO_SHOW" ? "No-show" : null].filter(Boolean).join(" · ") || undefined,
    href: `/properties/${v.propertyId}#viewings`,
  }));
};

const events: Source = async (agencyId, from, to) => {
  const rows = await prisma.calendarEvent.findMany({
    where: { agencyId, startAt: { gte: from, lt: to } },
    include: { property: { select: { address: true } }, partner: { select: { name: true } }, user: { select: { firstName: true, lastName: true } } },
    orderBy: { startAt: "asc" },
  });
  return rows.map((e) => ({
    key: `event-${e.id}`,
    kind: "event",
    at: e.startAt,
    end: e.endAt,
    allDay: e.allDay,
    title: e.title,
    detail: [e.property ? street(e.property.address) : null, e.partner?.name, e.user ? `${e.user.firstName} ${e.user.lastName}` : null].filter(Boolean).join(" · ") || undefined,
    href: `/calendar/${e.id}`,
    userId: e.userId,
  }));
};

/** The day each certificate, licence or membership runs out or has to be done by. */
const compliance: Source = async (agencyId, from, to) => {
  const items = await complianceItems(agencyId);
  return items.flatMap((i): CalendarItem[] => {
    // "Opens 15 Jan" is when a region can start registering, not something due.
    const at = i.status.date && i.status.state !== "none" ? londonTime(i.status.date) : null;
    if (!at || at < from || at >= to) return [];
    return [{ key: `compliance-${i.property?.id ?? "agency"}-${i.kind}`, kind: "compliance", at, allDay: true, title: `${KINDS[i.kind].label} due`, detail: i.property ? street(i.property.address) : "Your agency", href: i.href }];
  });
};

const SOURCES: Source[] = [viewings, events, compliance];

/** Everything dated in the agency between two instants, all-day items first within a day. */
export async function calendarItems(agencyId: string, from: Date, to: Date): Promise<CalendarItem[]> {
  const all = (await Promise.all(SOURCES.map((s) => s(agencyId, from, to)))).flat();
  return all.sort((a, b) => londonDay(a.at).localeCompare(londonDay(b.at)) || Number(!!b.allDay) - Number(!!a.allDay) || a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title));
}
