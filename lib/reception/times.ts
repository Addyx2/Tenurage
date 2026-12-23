import { slotLabel } from "@/lib/linkbot/campaign";
import { prisma } from "@/lib/db";
import { addDays, londonDay, londonTime } from "@/lib/time";

// Times Swarmp can offer for a visit or a call: working days in England, in
// office hours, when someone in Teamline should be free. Viewings don't use
// this: their times are the slots the office opened on the property.

/** Easter Sunday (the anonymous Gregorian method). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const weekend = (day: string) => weekday(day) === 0 || weekday(day) === 6;

/** The usual bank holidays in England. One-off ones, such as a coronation, aren't known here. */
export function bankHolidays(year: number): Set<string> {
  const firstMonday = (from: string) => addDays(from, (8 - weekday(from)) % 7);
  const sunday = easter(year);
  const days = new Set([addDays(sunday, -2), addDays(sunday, 1), firstMonday(`${year}-05-01`), firstMonday(`${year}-05-25`), firstMonday(`${year}-08-25`)]);
  // One that falls on a weekend moves to the next working day.
  for (const fixed of [`${year}-01-01`, `${year}-12-25`, `${year}-12-26`]) {
    let day = fixed;
    while (weekend(day) || days.has(day)) day = addDays(day, 1);
    days.add(day);
  }
  return days;
}

export const workingDay = (day: string) => !weekend(day) && !bankHolidays(Number(day.slice(0, 4))).has(day);

const HOURS = ["10:00", "11:00", "12:00", "14:00", "15:00", "16:00"];
const DAYS = 5;

/** Every time on the next few working days, before looking at who's busy. `notice` is how many working days ahead they start. */
export function workingTimes(now: Date, notice = 1): Date[] {
  const times: Date[] = [];
  let day = londonDay(now);
  for (let found = 0; found < notice - 1 + DAYS; ) {
    day = addDays(day, 1);
    if (!workingDay(day)) continue;
    if (++found >= notice) times.push(...HOURS.map((h) => londonTime(day, h)!));
  }
  return times;
}

const HOUR = 3_600_000;

/** Times someone could come or ring. A repair is done by a contractor, so only other visits to that property count against it. */
export async function freeTimes(agencyId: string, repairAt?: string, now = new Date()): Promise<{ at: Date; label: string }[]> {
  const times = workingTimes(now, repairAt ? 2 : 1);
  const from = times[0]!;
  const to = new Date(times.at(-1)!.getTime() + HOUR);
  let busy: (at: Date) => boolean;
  if (repairAt) {
    const visits = await prisma.repair.findMany({ where: { agencyId, propertyId: repairAt, status: "OPEN", visitAt: { gte: from, lte: to } }, select: { visitAt: true } });
    busy = (at) => visits.some((v) => Math.abs(v.visitAt!.getTime() - at.getTime()) < HOUR);
  } else {
    const during = { agencyId, startAt: { lt: to }, endAt: { gt: from } };
    const [people, events, viewings] = await Promise.all([
      prisma.user.count({ where: { agencyId, deactivatedAt: null } }),
      prisma.calendarEvent.findMany({ where: { ...during, allDay: false }, select: { startAt: true, endAt: true } }),
      prisma.viewing.findMany({ where: { ...during, status: "BOOKED" }, select: { startAt: true, endAt: true } }),
    ]);
    const taken = [...events, ...viewings];
    busy = (at) => taken.filter((t) => t.startAt.getTime() < at.getTime() + HOUR && t.endAt > at).length >= Math.max(1, people);
  }
  return times.filter((at) => !busy(at)).map((at) => ({ at, label: slotLabel(at) }));
}
