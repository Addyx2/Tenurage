import { addDays, londonTime } from "@/lib/time";

// The Calendar's days and its form. No database here. Days are "2026-12-22"
// strings and months "2026-12", UK time.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: string | undefined): s is string => !!s && DAY.test(s) && londonTime(s) !== null;

export const monthOf = (day: string) => day.slice(0, 7);

/** "2026-12" + 1 → "2027-01". */
export function addMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Every day on a month's page: whole weeks, Monday to Sunday. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${addMonth(month, 1)}-01`, -1);
  const fromMonday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -fromMonday(first));
  const end = addDays(last, 6 - fromMonday(last));
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Checks the appointment form. All-day ones run midnight to midnight. */
export function readEvent(form: Record<string, string>): { data: { title: string; startAt: Date; endAt: Date; allDay: boolean; notes: string } } | { error: string } {
  const get = (k: string) => (form[k] ?? "").trim();
  const title = get("title").slice(0, 120);
  if (!title) return { error: "Say what it is." };
  const day = get("day");
  if (!isDay(day) || day < "2000-01-01" || day > "2100-01-01") return { error: "Enter a real date." };
  const notes = get("notes").slice(0, 2000);
  if (get("allDay")) return { data: { title, startAt: londonTime(day)!, endAt: londonTime(addDays(day, 1))!, allDay: true, notes } };
  const startAt = londonTime(day, get("from"));
  const endAt = londonTime(day, get("to"));
  if (!startAt || !endAt) return { error: "Enter when it starts and ends, or tick all day." };
  if (endAt <= startAt) return { error: "It has to end after it starts." };
  return { data: { title, startAt, endAt, allDay: false, notes } };
}
