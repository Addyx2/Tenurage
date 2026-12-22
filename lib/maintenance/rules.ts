import type { Status } from "@/lib/compliance";
import { addDays, londonDay } from "@/lib/time";

// Where a repair is, and whether it's late. No database here.
//
// The days below are Tenurage's own targets, not the law: private landlords
// have to fix things in a reasonable time, and no number of days is set.

export const URGENCIES = {
  EMERGENCY: { label: "Emergency", days: 1, tone: "red", help: "Danger, no heating or hot water, a serious leak: within a day" },
  URGENT: { label: "Urgent", days: 7, tone: "amber", help: "Getting worse or hard to live with: within a week" },
  ROUTINE: { label: "Routine", days: 28, tone: "slate", help: "Everything else: within four weeks" },
} as const;
export type Urgency = keyof typeof URGENCIES;
export const isUrgency = (u: string | undefined): u is Urgency => !!u && Object.hasOwn(URGENCIES, u);
export const urgencyOf = (u: string) => URGENCIES[isUrgency(u) ? u : "ROUTINE"];

export const STAGES = {
  ARRANGE: "To arrange",
  WAITING: "Waiting for a date",
  BOOKED: "Visit booked",
  CHECK: "Is it fixed?",
  DONE: "Done",
  CANCELLED: "Not needed",
} as const;
export type Stage = keyof typeof STAGES;

export interface RepairLike {
  status: string;
  urgency: string;
  partnerId: string | null;
  assigneeId: string | null;
  visitAt: Date | null;
  createdAt: Date;
  doneAt: Date | null;
}

export function stageOf(r: RepairLike, now = new Date()): Stage {
  if (r.status === "DONE" || r.status === "CANCELLED") return r.status;
  if (r.visitAt) return r.visitAt > now ? "BOOKED" : "CHECK";
  return r.partnerId || r.assigneeId ? "WAITING" : "ARRANGE";
}

export const targetDay = (r: Pick<RepairLike, "urgency" | "createdAt">) => addDays(londonDay(r.createdAt), urgencyOf(r.urgency).days);

const short = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
const label = (day: string) => short.format(new Date(`${day}T00:00:00Z`));

/** How an open repair stands against its target. */
export function targetStatus(r: RepairLike, today = londonDay()): Status {
  if (r.status !== "OPEN") return { state: "none", label: STAGES[stageOf(r)], date: null };
  const date = targetDay(r);
  if (date < today) return { state: "overdue", label: `Target was ${label(date)}`, date };
  if (date <= addDays(today, 1)) return { state: "soon", label: date === today ? "Target is today" : "Target is tomorrow", date };
  return { state: "ok", label: `Target ${label(date)}`, date };
}
