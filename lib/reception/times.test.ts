import assert from "node:assert/strict";
import { test } from "node:test";

import { londonDay } from "@/lib/time";

import { bankHolidays, workingDay, workingTimes } from "./times";

test("England's bank holidays, with weekend ones moved to the next working day", () => {
  assert.deepEqual([...bankHolidays(2026)].sort(), ["2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28"]);
  assert.deepEqual([...bankHolidays(2027)].sort(), ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28"]);
  assert.equal(workingDay("2026-12-24"), true);
  assert.equal(workingDay("2026-12-27"), false);
});

test("visits are offered on the next five working days, in office hours, after the notice", () => {
  const days = (notice: number) => [...new Set(workingTimes(new Date("2026-12-23T23:30:00Z"), notice).map((t) => londonDay(t)))];
  assert.deepEqual(days(1), ["2026-12-24", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]);
  assert.deepEqual(days(2), ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04", "2027-01-05"]);
  // 10:00 is 10:00 in London in July too.
  assert.equal(workingTimes(new Date("2026-07-01T09:00:00Z"))[0]!.toISOString(), "2026-07-02T09:00:00.000Z");
});
