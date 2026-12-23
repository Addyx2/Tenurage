import { dayLabel, type Status } from "@/lib/compliance";
import { nextRentDay } from "@/lib/legals/rules";
import { poundsLabel } from "@/lib/pounds";
import { addDays } from "@/lib/time";

// What a tenant owes, and when Swarmp says something about it. No database
// here. Days are "2026-12-22" strings, UK time; money is in pence.
//
// Payments clear the oldest charge first. Rent is only called late once the
// bank has been read up to a day after it was due, so a statement nobody has
// uploaded never makes a tenant look late.

export interface Charge {
  id?: string;
  key: string;
  label: string;
  dueOn: string;
  amountPence: number;
}
export interface Line extends Charge {
  leftPence: number;
}
export interface Ledger {
  lines: Line[];
  /** What's due by today and not paid. */
  owedPence: number;
  /** Paid beyond everything due. */
  creditPence: number;
  /** Charges due and not fully paid, oldest first. */
  unpaid: Line[];
}

export function ledger(charges: Charge[], paidPence: number, today: string): Ledger {
  let left = paidPence;
  const lines = [...charges].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.key.localeCompare(b.key)).map((c) => {
    const used = Math.min(left, c.amountPence);
    left -= used;
    return { ...c, leftPence: c.amountPence - used };
  });
  const unpaid = lines.filter((l) => l.leftPence > 0 && l.dueOn <= today);
  return { lines, unpaid, owedPence: unpaid.reduce((n, l) => n + l.leftPence, 0), creditPence: left };
}

/** The rent days from one day to another, both included. A month has one, keyed "2026-12". */
export function rentDays(from: string, to: string, rentDay: number): { key: string; dueOn: string }[] {
  const days = [];
  for (let d = nextRentDay(from, rentDay); d <= to; d = nextRentDay(addDays(d, 1), rentDay)) days.push({ key: d.slice(0, 7), dueOn: d });
  return days;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function rentStatus(l: Ledger, checkedTo: string | null, today: string): Status {
  const first = l.unpaid[0];
  if (!first) {
    if (!l.lines.length) return { state: "none", label: "Nothing due yet", date: null };
    return { state: "ok", label: l.creditPence ? `${poundsLabel(l.creditPence)} ahead` : "Paid", date: null };
  }
  const owed = poundsLabel(l.owedPence);
  if (first.dueOn === today) return { state: "soon", label: `${owed} due today`, date: today };
  if (!checkedTo || checkedTo <= first.dueOn) return { state: "missing", label: `${owed} due ${dayLabel(first.dueOn)}, bank not checked since`, date: first.dueOn };
  const days = daysBetween(first.dueOn, today);
  return { state: "overdue", label: `${owed} late, ${days} ${days === 1 ? "day" : "days"}`, date: first.dueOn };
}

/** After this many days with nothing back, someone should ring them. */
export const RING_DAYS = 14;

export interface Sent {
  key: string;
  status: string;
  createdOn: string;
}
export interface Plan {
  /** The charge the messages are about, by the day it was due. */
  about: string;
  tenant: 1 | 2 | null;
  landlord: boolean;
  team: boolean;
}

export const tenantKey = (about: string, stage: number) => `${about}:TENANT:${stage}`;
export const landlordKey = (about: string, landlordId: string, what: "late" | "paid") => `${about}:LANDLORD:${landlordId}:${what}`;
export const teamKey = (about: string) => `${about}:TEAM`;

/**
 * What should be said about late rent today, if anything. Each month's rent
 * has its own two messages. The second waits for the first to have been sent
 * or skipped, however late tracking started.
 */
export function plan(l: Ledger, checkedTo: string | null, today: string, days: { firstDays: number; secondDays: number }, before: Sent[]): Plan | null {
  const late = (c: Charge, n: number) => daysBetween(c.dueOn, today) >= n;
  const about = l.unpaid.filter((c) => late(c, days.firstDays)).at(-1);
  // The bank has to have been read past the grace days, and lately.
  if (!about || !checkedTo || checkedTo < addDays(about.dueOn, days.firstDays - 1) || checkedTo < addDays(today, -3)) return null;
  const find = (key: string) => before.find((s) => s.key === key);
  const finished = (s: Sent | undefined) => !!s && s.status !== "READY";
  const first = find(tenantKey(about.dueOn, 1));
  const second = find(tenantKey(about.dueOn, 2));
  const secondDue = late(about, days.secondDays) && finished(first) && first!.createdOn <= addDays(today, days.firstDays - days.secondDays);
  return {
    about: about.dueOn,
    tenant: !finished(first) ? 1 : secondDue && !finished(second) ? 2 : null,
    landlord: late(about, days.secondDays),
    team: late(about, RING_DAYS) && finished(second),
  };
}

const firstNames = (tenants: string) => {
  const names = tenants.split(/\s*(?:,|&|\band\b)\s*/i).map((n) => n.replace(/^(mr|mrs|ms|miss|dr|mx)\.?\s+/i, "").split(/\s+/)[0]!).filter(Boolean);
  return names.length > 3 || !names.length ? "all" : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;
};
const shortDay = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" });
const said = (day: string) => shortDay.format(new Date(`${day}T00:00:00Z`));

/** What a tenant is sent. It never threatens, or adds a fee. */
export function tenantText(stage: 1 | 2, t: { tenants: string; street: string; agencyPhone: string | null }, l: Ledger): string {
  const first = l.unpaid[0]!;
  const what = l.unpaid.length > 1 ? `${poundsLabel(l.owedPence)} of rent for ${t.street} is unpaid, going back to ${said(first.dueOn)}` : first.leftPence < first.amountPence ? `${poundsLabel(first.leftPence)} of the rent for ${t.street} due on ${said(first.dueOn)} is still unpaid` : `the rent of ${poundsLabel(first.leftPence)} for ${t.street} was due on ${said(first.dueOn)} and we can't see it yet`;
  const reach = `reply here${t.agencyPhone ? ` or call ${t.agencyPhone}` : ""}`;
  return stage === 1
    ? `Hi ${firstNames(t.tenants)}, ${what}. If you've just paid, thank you, and ignore this. If something's wrong, ${reach}.`
    : `Hi ${firstNames(t.tenants)}, ${what}. Please pay it or tell us when you can: ${reach}. If money is tight we'd like to help, and moneyhelper.org.uk has free debt advice.`;
}

/** What a landlord is told. It leaves out who the tenant is and why. */
export function landlordText(what: "late" | "paid", t: { name: string; street: string; dueOn: string }, owedPence: number): string {
  const hi = `Hi ${t.name},`;
  return what === "late"
    ? `${hi} ${poundsLabel(owedPence)} of rent for ${t.street} is late. The last of it was due on ${said(t.dueOn)}. We're following it up with the tenant and will tell you when it's in.`
    : `${hi} the late rent for ${t.street}, due on ${said(t.dueOn)}, has now been paid.`;
}
