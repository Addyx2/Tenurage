import { KINDS } from "@/lib/compliance";
import { complianceItems, day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { nextOn } from "@/lib/disposition/rules";
import { dealFacts } from "@/lib/disposition/store";
import { ownerItems } from "@/lib/legals/owners-store";
import { legalItems } from "@/lib/legals/store";
import { londonDay, londonTime } from "@/lib/time";

// Everything with a date, for the Calendar. Each feature that has dates adds a
// source here: a kind in CALENDAR_KINDS, and a function in SOURCES that returns
// its items between two instants. The page needs no other change.

export const CALENDAR_KINDS = {
  viewing: { label: "Viewings", dot: "bg-sky-500" },
  event: { label: "Appointments", dot: "bg-slate-900" },
  compliance: { label: "Compliance", dot: "bg-amber-500" },
  repair: { label: "Repair visits", dot: "bg-emerald-500" },
  legal: { label: "Legals", dot: "bg-violet-500" },
  deal: { label: "Offers", dot: "bg-rose-400" },
  asset: { label: "Assets", dot: "bg-teal-500" },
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

/** Contractors' visits. Finished repairs keep theirs, so the past still reads right. */
const repairs: Source = async (agencyId, from, to) => {
  const rows = await prisma.repair.findMany({
    where: { agencyId, visitAt: { gte: from, lt: to }, status: { not: "CANCELLED" } },
    include: { property: { select: { address: true } }, partner: { select: { name: true } }, assignee: { select: { firstName: true, lastName: true } } },
  });
  return rows.map((r) => ({
    key: `repair-${r.id}`,
    kind: "repair",
    at: r.visitAt!,
    title: `${r.title} at ${street(r.property.address)}`,
    detail: [r.partner?.name, r.assignee ? `${r.assignee.firstName} ${r.assignee.lastName}` : null].filter(Boolean).join(" · ") || undefined,
    href: `/maintenance/${r.id}`,
    userId: r.assigneeId,
  }));
};

/** Tenancies starting, and each deadline in Legals. */
const legals: Source = async (agencyId, from, to) => {
  const within = (d: string | null) => {
    const at = d ? londonTime(d) : null;
    return at && at >= from && at < to ? at : null;
  };
  const [items, owners, starting] = await Promise.all([
    legalItems(agencyId),
    ownerItems(agencyId),
    prisma.tenancy.findMany({ where: { agencyId, startOn: { gte: toDate(londonDay(from))!, lt: toDate(londonDay(to))! } }, include: { property: { select: { address: true } } } }),
  ]);
  return [
    ...items.flatMap((i): CalendarItem[] => {
      const at = i.status.state === "none" ? null : within(i.status.date);
      return at ? [{ key: `legal-${i.key}`, kind: "legal", at, allDay: true, title: `${i.label}: ${i.status.label.charAt(0).toLowerCase()}${i.status.label.slice(1)}`, detail: `${street(i.address)} · ${i.tenants}`, href: `/legals/${i.tenancyId}` }] : [];
    }),
    ...owners.flatMap((i): CalendarItem[] => {
      const at = i.status.state === "none" ? null : within(i.status.date);
      return at ? [{ key: `legal-${i.key}`, kind: "legal", at, allDay: true, title: i.area === "other" ? i.label : `${i.label}: ${i.status.label.charAt(0).toLowerCase()}${i.status.label.slice(1)}`, detail: [i.area === "landlords" ? i.about : street(i.about), i.detail].filter(Boolean).join(" · "), href: i.href }] : [];
    }),
    ...starting.map((t): CalendarItem => ({ key: `tenancy-${t.id}`, kind: "legal", at: londonTime(day(t.startOn)!)!, allDay: true, title: `Tenancy starts at ${street(t.property.address)}`, detail: t.tenants, href: `/legals/${t.id}` })),
  ];
};

/** The next deadline on each open offer. */
const deals: Source = async (agencyId, from, to) => {
  const rows = await prisma.deal.findMany({ where: { agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } }, include: { property: { select: { address: true } } } });
  return rows.flatMap((d): CalendarItem[] => {
    const next = nextOn(dealFacts(d), londonDay());
    const at = next?.date ? londonTime(next.date) : null;
    return next && at && at >= from && at < to ? [{ key: `deal-${d.id}`, kind: "deal", at, allDay: true, title: next.label, detail: `${street(d.property.address)} · ${d.name}`, href: `/disposition/${d.id}` }] : [];
  });
};

/** Services due and guarantees ending on what's in each property, and its insurance renewing. */
const assets: Source = async (agencyId, from, to) => {
  // The columns are days, so a day either side covers the clocks; `within` is exact.
  const near = { gte: toDate(londonDay(from))!, lte: toDate(londonDay(to))! };
  const within = (d: Date | null) => {
    const at = d && londonTime(day(d)!);
    return at && at >= from && at < to ? at : null;
  };
  const [things, covers] = await Promise.all([
    prisma.asset.findMany({ where: { agencyId, status: "HERE", OR: [{ serviceDueOn: near }, { warrantyUntil: near }] }, include: { property: { select: { address: true } } } }),
    prisma.propertyCover.findMany({ where: { agencyId, renewsOn: near }, include: { property: { select: { address: true } } } }),
  ]);
  return [
    ...things.flatMap((a) => ([["service", a.serviceDueOn, `${a.name}: service due`], ["guarantee", a.warrantyUntil, `${a.name}: guarantee ends`]] as const).flatMap(([what, on, title]): CalendarItem[] => {
      const at = within(on);
      return at ? [{ key: `asset-${what}-${a.id}`, kind: "asset", at, allDay: true, title, detail: street(a.property.address), href: `/properties/${a.propertyId}/assets/${a.id}` }] : [];
    })),
    ...covers.flatMap((c): CalendarItem[] => {
      const at = within(c.renewsOn);
      return at ? [{ key: `cover-${c.id}`, kind: "asset", at, allDay: true, title: "Insurance renews", detail: [street(c.property.address), c.insurer].filter(Boolean).join(" · "), href: `/properties/${c.propertyId}/assets#insurance` }] : [];
    }),
  ];
};

const SOURCES: Source[] = [viewings, events, compliance, repairs, legals, deals, assets];

/** Everything dated in the agency between two instants, all-day items first within a day. */
export async function calendarItems(agencyId: string, from: Date, to: Date): Promise<CalendarItem[]> {
  const all = (await Promise.all(SOURCES.map((s) => s(agencyId, from, to)))).flat();
  return all.sort((a, b) => londonDay(a.at).localeCompare(londonDay(b.at)) || Number(!!b.allDay) - Number(!!a.allDay) || a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title));
}
