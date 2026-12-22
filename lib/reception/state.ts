const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });

/** Where Swarmp is with someone it's talking to, or null when it isn't. */
export function talkState(e: { status: string; auto: boolean; nextAt: Date | null }, now = new Date()): { label: string; tone: "blue" | "slate"; busy: boolean } | null {
  if (e.status !== "AI" || !e.auto) return null;
  if (!e.nextAt) return { label: "Waiting for them", tone: "slate", busy: false };
  // A turn in progress is at most a couple of minutes ahead; anything later is waiting for the morning.
  return e.nextAt.getTime() - now.getTime() > 5 * 60_000 ? { label: `Texts them at ${time.format(e.nextAt)}`, tone: "slate", busy: false } : { label: "Swarmp is replying", tone: "blue", busy: true };
}
