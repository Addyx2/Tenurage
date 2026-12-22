import { addMonths, dayLabel, SOON_DAYS, type Status } from "@/lib/compliance";
import { poundsLabel } from "@/lib/pounds";
import { addDays } from "@/lib/time";

// The dates that come with a tenancy in England, and with the notices given on
// it. No database here. Days are "2026-12-22" strings, UK time.
//
// Tenurage keeps dates; it doesn't write notices or give legal advice. The
// rules come from official guidance, read on 22 December 2026:
// - Notice periods for each ground, and that a notice lasts 12 months:
//   https://www.gov.uk/government/publications/guide-to-the-renters-rights-act/guide-to-the-renters-rights-act
//   https://www.gov.uk/government/publications/grounds-for-possession-guidance-for-landlords-and-letting-agents/grounds-for-possession-guidance-for-landlords-and-letting-agents
// - Rent increases: Form 4A, two months' notice, once a year, not in the first year.
//   https://www.gov.uk/guidance/renting-out-your-property-guidance-for-landlords-and-letting-agents/rent-increases
// - Written information before signing (tenancies from 1 May 2026), or the
//   Information Sheet by 31 May 2026 (earlier ones).
//   https://www.gov.uk/guidance/renting-out-your-property-guidance-for-landlords-and-letting-agents/tenancy-agreements-written-information-for-your-tenant
// - Deposits: protected, and the tenant told how, within 30 days of getting it.
//   https://www.gov.uk/tenancy-deposit-protection
//   https://www.gov.uk/tenancy-deposit-protection/information-landlords-must-give-tenants
// - Deposit limit: five weeks' rent, or six from £50,000 a year.
//   https://www.gov.uk/guidance/renting-out-your-property-guidance-for-landlords-and-letting-agents/rent-payments-and-deposits
// - Right to rent: before the agreement, and again before a time limit runs out.
//   https://www.gov.uk/government/publications/landlords-guide-to-right-to-rent-checks

/** The day the Renters' Rights Act's tenancy rules began. */
export const ACT_DAY = "2026-05-01";
const SHEET_DAY = "2026-05-31";

export const FORMS_URL = "https://www.gov.uk/guidance/assured-tenancy-forms";
export const GROUNDS_URL = "https://www.gov.uk/government/publications/grounds-for-possession-guidance-for-landlords-and-letting-agents/grounds-for-possession-guidance-for-landlords-and-letting-agents";

export interface TenancyDates {
  rent: number;
  rentDay: number;
  rentChangedOn: string | null;
  startOn: string;
  endOn: string | null;
  rightToRentOn: string | null;
  rightToRentUntil: string | null;
  termsOn: string | null;
  depositPence: number | null;
  depositOn: string | null;
  protectedOn: string | null;
  depositInfoOn: string | null;
}

export interface LegalItem {
  key: "rightToRent" | "terms" | "protect" | "depositInfo" | "limit";
  label: string;
  help: string;
  status: Status;
}

const soonOrLater = (date: string, today: string, late: string, due: string): Status => (date < today ? { state: "overdue", label: `${late} ${dayLabel(date)}`, date } : { state: "soon", label: `${due} ${dayLabel(date)}`, date });
const ok = (label: string): Status => ({ state: "ok", label, date: null });
const missing = (label = "No record"): Status => ({ state: "missing", label, date: null });

/** The most a deposit can be, in pence. */
export function depositLimit(rent: number): number {
  const year = rent * 12;
  return Math.floor((year * 100 * (year < 50_000 ? 5 : 6)) / 52);
}

/** What the law asks for on a tenancy, and where each thing stands. Nothing once it has ended. */
export function tenancyItems(t: TenancyDates, today: string): LegalItem[] {
  if (t.endOn && t.endOn < today) return [];
  const before = (day: string | null, done: string): Status => {
    if (day) return ok(`${done} ${dayLabel(day)}${day > t.startOn ? ", after it started" : ""}`);
    return t.startOn > today ? { state: "soon", label: `Before ${dayLabel(t.startOn)}`, date: t.startOn } : missing();
  };

  let rightToRent = before(t.rightToRentOn, "Checked");
  if (t.rightToRentOn && t.rightToRentUntil) {
    const until = t.rightToRentUntil;
    if (until < today) rightToRent = { state: "overdue", label: `Check again: ran out ${dayLabel(until)}`, date: until };
    else rightToRent = { state: until <= addDays(today, SOON_DAYS) ? "soon" : "ok", label: `Check again by ${dayLabel(until)}`, date: until };
  }

  const newer = t.startOn >= ACT_DAY;
  const terms = newer || t.termsOn ? before(t.termsOn, "Given") : soonOrLater(SHEET_DAY, today, "Was due", "Give by");
  if (!newer && t.termsOn) terms.label = `Given ${dayLabel(t.termsOn)}`;

  const items: LegalItem[] = [
    { key: "rightToRent", label: "Right to rent", help: "Check every adult before they sign. If someone's right has an end date, check again before it.", status: rightToRent },
    newer
      ? { key: "terms", label: "Written terms", help: "The written information every tenant must have before they sign.", status: terms }
      : { key: "terms", label: "Information Sheet", help: "For tenancies from before May 2026: the government's Information Sheet, or written terms if nothing was in writing.", status: terms },
  ];

  const deposit = (done: string | null, verb: string): Status => {
    if (t.depositPence === null) return missing("No deposit recorded");
    if (t.depositPence === 0) return { state: "none", label: "No deposit", date: null };
    if (!t.depositOn) return t.startOn > today ? { state: "none", label: "Not received yet", date: null } : missing("Add when it was received");
    const by = addDays(t.depositOn, 30);
    if (done) return ok(`${verb} ${dayLabel(done)}${done > by ? ", late" : ""}`);
    return soonOrLater(by, today, "Was due", "By");
  };
  items.push(
    { key: "protect", label: "Deposit protected", help: "In a government-approved scheme within 30 days of getting it. Without it, a court won't give the property back.", status: deposit(t.protectedOn, "Protected") },
    { key: "depositInfo", label: "Deposit details given", help: "Tell the tenant how it's protected, within the same 30 days.", status: deposit(t.depositInfoOn, "Given") },
  );
  if (t.depositPence !== null && t.depositPence > depositLimit(t.rent)) {
    items.push({ key: "limit", label: "Deposit over the limit", help: "The limit is five weeks' rent, or six when the year's rent is £50,000 or more.", status: { state: "overdue", label: `Limit is ${poundsLabel(depositLimit(t.rent))}`, date: null } });
  }
  return items;
}

export type NoticeKind = "RENT" | "POSSESSION" | "TENANT";
export const NOTICE_KINDS: Record<NoticeKind, { label: string; short: string; effective: string }> = {
  RENT: { label: "Rent increase", short: "Form 4A", effective: "New rent starts" },
  POSSESSION: { label: "Notice to leave", short: "Form 3A, section 8", effective: "Notice runs out" },
  TENANT: { label: "Tenant's notice", short: "From the tenant", effective: "Tenancy ends" },
};
export const isNoticeKind = (k: string | undefined): k is NoticeKind => !!k && Object.hasOwn(NOTICE_KINDS, k);

/** The grounds a private landlord is likely to use. The rarer ones need advice, so they aren't here. */
export const GROUNDS: { code: string; label: string; months?: number; days?: number; afterYear?: boolean }[] = [
  { code: "1", label: "The landlord or close family are moving in", months: 4, afterYear: true },
  { code: "1A", label: "The landlord is selling", months: 4, afterYear: true },
  { code: "2", label: "The mortgage lender is repossessing", months: 4 },
  { code: "4A", label: "Student house needed for new students", months: 4 },
  { code: "6", label: "Demolition or major works", months: 4 },
  { code: "6B", label: "To comply with enforcement action", months: 4 },
  { code: "7", label: "The tenant has died", months: 2 },
  { code: "7A", label: "Serious crime or antisocial behaviour", days: 0 },
  { code: "7B", label: "No right to rent", days: 14 },
  { code: "8", label: "At least three months' rent owed", days: 28 },
  { code: "9", label: "Suitable other home available", months: 2 },
  { code: "10", label: "Some rent owed", days: 28 },
  { code: "11", label: "Rent often late", days: 28 },
  { code: "12", label: "Broke the tenancy agreement", days: 14 },
  { code: "13", label: "Damaged the property", days: 14 },
  { code: "14", label: "Antisocial behaviour", days: 0 },
  { code: "15", label: "Damaged the furniture", days: 14 },
  { code: "17", label: "Lied to get the tenancy", days: 14 },
];
export const groundOf = (code: string) => GROUNDS.find((g) => g.code === code);

const latest = (...days: (string | null)[]) => days.reduce<string>((a, d) => (d && d > a ? d : a), "");

/**
 * The first day every ground's notice has run out. With several grounds
 * that's the longest, which is right for all of them.
 */
export function earliestPossession(codes: string[], servedOn: string, startOn: string): string {
  return latest(...codes.flatMap((c) => {
    const g = groundOf(c);
    if (!g) return [];
    return [g.months ? addMonths(servedOn, g.months) : addDays(servedOn, g.days ?? 0), g.afterYear ? addMonths(startOn, 12) : null];
  }));
}

/** The next day rent falls due, from a day on. The 31st means the last day of a shorter month. */
export function nextRentDay(from: string, rentDay: number): string {
  const inMonth = (month: string) => {
    const last = Number(addDays(addMonths(`${month}-01`, 1), -1).slice(8));
    return `${month}-${String(Math.min(rentDay, last)).padStart(2, "0")}`;
  };
  const here = inMonth(from.slice(0, 7));
  return here >= from ? here : inMonth(addMonths(`${from.slice(0, 7)}-01`, 1).slice(0, 7));
}

/** The first day a new rent can start: two months on, a year after the tenancy began or the rent last went up. */
export const earliestRent = (t: Pick<TenancyDates, "startOn" | "rentChangedOn">, servedOn: string) => latest(addMonths(servedOn, 2), addMonths(t.startOn, 12), t.rentChangedOn ? addMonths(t.rentChangedOn, 12) : null);

/** The last day to go to court on a notice to leave. */
export const courtBy = (servedOn: string) => addMonths(servedOn, 12);

export function noticeStatus(n: { kind: string; status: string; servedOn: string; effectiveOn: string }, today: string): Status {
  if (n.status === "WITHDRAWN") return { state: "none", label: "Withdrawn", date: null };
  if (n.status === "DONE") return { state: "none", label: "Finished", date: null };
  const date = n.effectiveOn;
  const passed = date <= today;
  if (n.kind === "RENT") return passed ? { state: "soon", label: `New rent from ${dayLabel(date)}: confirm it`, date } : { state: "ok", label: `New rent from ${dayLabel(date)}`, date };
  if (n.kind === "TENANT") return passed ? { state: "soon", label: `Ended ${dayLabel(date)}: confirm it`, date } : { state: "ok", label: `Leaving ${dayLabel(date)}`, date };
  const by = courtBy(n.servedOn);
  if (!passed) return { state: "ok", label: `Runs out ${dayLabel(date)}`, date };
  if (by < today) return { state: "overdue", label: `Expired ${dayLabel(by)}`, date: by };
  return { state: "soon", label: `Apply to court by ${dayLabel(by)}`, date: by };
}
