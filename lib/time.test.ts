import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, londonDay, londonDayRange, londonTime, nextTextingTime, textingHours } from "./time";

test("a time typed in the office is London time, winter and summer", () => {
  assert.equal(londonTime("2026-01-10", "10:00")!.toISOString(), "2026-01-10T10:00:00.000Z");
  assert.equal(londonTime("2026-07-04", "10:00")!.toISOString(), "2026-07-04T09:00:00.000Z");
  // The clocks go forward on 28 March 2027 and back on 31 October 2027.
  assert.equal(londonTime("2027-03-28", "00:30")!.toISOString(), "2027-03-28T00:30:00.000Z");
  assert.equal(londonTime("2027-03-28", "10:00")!.toISOString(), "2027-03-28T09:00:00.000Z");
  assert.equal(londonTime("2027-10-31", "10:00")!.toISOString(), "2027-10-31T10:00:00.000Z");
});

test("nonsense days and times are refused", () => {
  for (const [d, t] of [["2026-02-30", "10:00"], ["2026-02-10", "25:00"], ["", "10:00"], ["2026-02-10", "ten"]]) assert.equal(londonTime(d!, t), null);
});

test("London's day, just after midnight in summer", () => {
  assert.equal(londonDay(new Date("2026-07-03T23:30:00Z")), "2026-07-04");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  const r = londonDayRange(new Date("2027-03-28T12:00:00Z"));
  assert.equal(r.to.getTime() - r.from.getTime(), 23 * 3_600_000, "the day the clocks go forward has 23 hours");
});

test("Swarmp Push starts conversations from 8am to 8pm only", () => {
  assert.equal(textingHours(new Date("2026-07-04T07:00:00Z")), true);
  assert.equal(textingHours(new Date("2026-07-04T06:59:00Z")), false);
  assert.equal(textingHours(new Date("2026-07-04T19:00:00Z")), false);
  assert.equal(nextTextingTime(new Date("2026-07-04T21:00:00Z")).toISOString(), "2026-07-05T07:00:00.000Z");
  assert.equal(nextTextingTime(new Date("2026-01-04T02:00:00Z")).toISOString(), "2026-01-04T08:00:00.000Z");
});
