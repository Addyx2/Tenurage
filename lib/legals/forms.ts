import { dayLabel, isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { isFileHref } from "@/lib/files/types";
import { toE164 } from "@/lib/integrations/phone";
import { toPence, toPounds } from "@/lib/pounds";

import { earliestPossession, earliestRent, groundOf, isNoticeKind, type NoticeKind, type TenancyDates } from "./rules";

type Values = Record<string, string>;
const HTTPS = /^https:\/\/[^\s]+\.[^\s]+$/i;

function readLink(v: Values): { link: string | null } | { error: string } {
  const link = v.link ?? "";
  return !link || isFileHref(link) || (HTTPS.test(link) && link.length <= 1000) ? { link: link || null } : { error: "The document link must start with https://" };
}

/** Checks the tenancy form. */
export function readTenancy(v: Values, today: string) {
  const tenants = v.tenants ?? "";
  if (!tenants) return { error: "Enter the tenants' names." };
  if (v.phone && !toE164(v.phone)) return { error: "That phone number doesn't look right, e.g. 07700 900123" };
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { error: "That email address doesn't look right." };
  const rent = toPounds(v.rent ?? "");
  if (!rent) return { error: "Enter the monthly rent in whole pounds." };
  const rentDay = Number(v.rentDay || 1);
  if (!Number.isInteger(rentDay) || rentDay < 1 || rentDay > 31) return { error: "The rent day is a day of the month, 1 to 31." };
  if (!isDay(v.startOn ?? "") || v.startOn! < "1950-01-01") return { error: "Enter the day it starts." };
  const dates: Record<string, Date | null> = {};
  for (const [key, label] of [["rentChangedOn", "the last rent increase"], ["rightToRentOn", "the right to rent check"], ["termsOn", "the written terms"], ["depositOn", "the deposit"], ["protectedOn", "the deposit's protection"], ["depositInfoOn", "the deposit details"]] as const) {
    const day = v[key];
    if (day && !isDay(day)) return { error: `Enter a real day for ${label}.` };
    if (day && day > today) return { error: `The day for ${label} can't be in the future.` };
    dates[key] = toDate(day || null);
  }
  if (v.rightToRentUntil && !isDay(v.rightToRentUntil)) return { error: "Enter a real day for when their right to rent runs out." };
  const depositPence = v.deposit ? toPence(v.deposit) : null;
  if (v.deposit && depositPence === null) return { error: "Enter the deposit as an amount, or 0 for none." };
  if (v.depositOn && v.protectedOn && v.protectedOn < v.depositOn) return { error: "The deposit can't be protected before it was received." };
  const link = readLink(v);
  if ("error" in link) return { error: link.error };
  return {
    data: {
      tenants: tenants.slice(0, 300),
      phone: v.phone ? toE164(v.phone) : null,
      email: v.email || null,
      rent,
      rentDay,
      startOn: toDate(v.startOn!)!,
      rentChangedOn: dates.rentChangedOn!,
      rightToRentOn: dates.rightToRentOn!,
      rightToRentUntil: toDate(v.rightToRentUntil || null),
      termsOn: dates.termsOn!,
      depositPence,
      depositOn: dates.depositOn!,
      protectedOn: dates.protectedOn!,
      depositScheme: (v.depositScheme ?? "").slice(0, 120),
      depositInfoOn: dates.depositInfoOn!,
      link: link.link,
      notes: (v.notes ?? "").slice(0, 2000),
    },
  };
}

/** Checks a notice against the earliest day the law allows for it. */
export function readNotice(v: Values, t: TenancyDates, today: string) {
  if (!isNoticeKind(v.kind)) return { error: "Choose the kind of notice." };
  const kind: NoticeKind = v.kind;
  const { servedOn = "", effectiveOn = "" } = v;
  if (!isDay(servedOn)) return { error: "Enter the day it was given." };
  if (servedOn > today) return { error: "Record a notice once it has been given, not before." };
  if (servedOn < t.startOn) return { error: "It can't have been given before the tenancy started." };
  if (!isDay(effectiveOn)) return { error: "Enter the day it takes effect." };
  if (effectiveOn < servedOn) return { error: "It can't take effect before it was given." };
  const grounds = kind === "POSSESSION" ? (v.grounds ?? "").split(",").filter((g) => groundOf(g)) : [];
  let newRent: number | null = null;
  if (kind === "RENT") {
    newRent = toPounds(v.newRent ?? "");
    if (!newRent || newRent <= t.rent) return { error: `Enter the new monthly rent, above £${t.rent.toLocaleString("en-GB")}.` };
    const earliest = earliestRent(t, servedOn);
    if (effectiveOn < earliest) return { error: `Too soon. The earliest the new rent can start is ${dayLabel(earliest)}.` };
  }
  if (kind === "POSSESSION") {
    if (!grounds.length) return { error: "Choose at least one ground." };
    const earliest = earliestPossession(grounds, servedOn, t.startOn);
    if (effectiveOn < earliest) return { error: `Too soon. For those grounds the earliest is ${dayLabel(earliest)}.` };
  }
  const link = readLink(v);
  if ("error" in link) return { error: link.error };
  return { data: { kind, grounds, newRent, servedOn: toDate(servedOn)!, effectiveOn: toDate(effectiveOn)!, link: link.link, notes: (v.notes ?? "").slice(0, 2000) } };
}
