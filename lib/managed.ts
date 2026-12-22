import type { Prisma } from "@prisma/client";

import { toDate } from "@/lib/compliance-store";

import { dayLabel } from "./compliance";

// Properties are the homes the agency looks after; Listings are the ones it's
// offering out. A home to let is in both until it's let. One for sale is only
// in Listings, unless there's a tenant in it or the agency manages it.

/** The homes the agency looks after, for a query. */
export const managed = (today: string): Prisma.PropertyWhereInput => {
  const last = [{ endOn: null }, { endOn: { gte: toDate(today)! } }];
  const ended = [{ endedOn: null }, { endedOn: { gte: toDate(today)! } }];
  return { OR: [{ market: "LET" }, { tenancies: { some: { OR: last } } }, { agreements: { some: { kind: { in: ["LET_ONLY", "RENT_COLLECTION", "MANAGED"] }, OR: ended } } }] };
};

export interface Stay {
  startOn: string;
  endOn: string | null;
}

export interface Home<T extends Stay> {
  /** Someone lives there. */
  let: boolean;
  /** The tenancy running now, or the next to start. */
  tenancy: T | null;
  label: string;
  tone: "green" | "amber" | "blue" | "slate";
}

/** Who has a home today, going by its tenancies first and its status after. */
export function homeState<T extends Stay>(p: { market: string; status: string; tenancies: T[] }, today: string): Home<T> {
  const live = p.tenancies.filter((t) => !t.endOn || t.endOn >= today).sort((a, b) => a.startOn.localeCompare(b.startOn));
  const now = live.find((t) => t.startOn <= today);
  if (now) return { let: true, tenancy: now, label: now.endOn ? `Leaving ${dayLabel(now.endOn)}` : "Let", tone: now.endOn ? "amber" : "green" };
  if (live[0]) return { let: false, tenancy: live[0], label: `Moving in ${dayLabel(live[0].startOn)}`, tone: "blue" };
  const left = p.tenancies.map((t) => t.endOn!).sort().at(-1);
  // Marked let by hand, and nobody has added who lives there.
  if (p.status === "LET" && !left) return { let: true, tenancy: null, label: "Let, no tenancy recorded", tone: "amber" };
  if (p.status === "LET_AGREED") return { let: false, tenancy: null, label: "Let agreed", tone: "blue" };
  if (p.status === "AVAILABLE") return { let: false, tenancy: null, label: p.market === "SALE" ? "For sale" : "To let", tone: "slate" };
  return { let: false, tenancy: null, label: left ? `Empty since ${dayLabel(left)}` : "Off the market", tone: "slate" };
}
