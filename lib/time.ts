// Agencies work in UK time, whatever clock the server keeps (Vercel's is UTC).
// Anything typed or shown as a day or a time goes through here, so a 10:00
// viewing is 10:00 in Bristol in July as well as in January.

export const TZ = "Europe/London";

const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** How far London is ahead of UTC at an instant, in milliseconds. */
function offsetAt(ms: number): number {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000;
}

/** "2026-07-04", "10:00" → that moment in London. Null when it isn't a real day and time. */
export function londonTime(day: string, time = "00:00"): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!d || !t || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  if (new Date(wall).toISOString().slice(0, 10) !== day) return null;
  // The offset is read at the guess, then again at the corrected instant, for days when the clocks change.
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess));
}

/** The London calendar day of an instant, as "2026-07-04". */
export function londonDay(at: Date = new Date()): string {
  const p = Object.fromEntries(parts.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** "2026-03-28" + 1 → "2026-03-29". */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Midnight to midnight in London, `offset` days from today. */
export function londonDayRange(at: Date = new Date(), offset = 0): { from: Date; to: Date } {
  const day = addDays(londonDay(at), offset);
  return { from: londonTime(day)!, to: londonTime(addDays(day, 1))! };
}

const OPENS = "08:00";
const CLOSES = "20:00";

/** Swarmp Push only starts conversations between 8am and 8pm. Replies to someone who texts first go at any time. */
export function textingHours(at: Date = new Date()): boolean {
  const day = londonDay(at);
  return at >= londonTime(day, OPENS)! && at < londonTime(day, CLOSES)!;
}

/** The next moment Swarmp Push may start texting: now, or the next 8am. */
export function nextTextingTime(at: Date = new Date()): Date {
  if (textingHours(at)) return at;
  const today = londonTime(londonDay(at), OPENS)!;
  return at < today ? today : londonTime(addDays(londonDay(at), 1), OPENS)!;
}
