// The words at the top of Today.
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
export const count = (n: number, one: string, many = `${one}s`) => `${WORDS[n] ?? n} ${n === 1 ? one : many}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The day in a sentence, for the headline. While an agency is still setting up,
 * the steps left for this person are said too, so it never says nothing is
 * waiting above a list of things to do. `next` is when the next viewing is, if
 * there are none today.
 */
export function daySummary({ viewings, next, slotsTomorrow, needs, stepsLeft }: { viewings: number; next: string | null; slotsTomorrow: number; needs: number; stepsLeft: number }): string {
  const day = viewings ? count(viewings, "viewing") + " today" : next ? `no viewings today; next is ${next}` : null;
  const things = needs ? `${count(needs, "thing")} for you` : null;
  const parts = stepsLeft
    ? day ? [day, `${count(stepsLeft, "setup step")} left`] : [`${count(stepsLeft, "setup step")} left to get started`, things]
    : [day ?? "no viewings booked", slotsTomorrow ? `${count(slotsTomorrow, "slot")} to fill tomorrow` : things ?? "nothing waiting on you"];
  return cap(parts.filter(Boolean).join(", ")) + ".";
}
