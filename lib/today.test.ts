import assert from "node:assert/strict";
import { test } from "node:test";

import { readClosed, writeClosed } from "./nav";
import { daySummary } from "./today";

const quiet = { viewings: 0, next: null, slotsTomorrow: 0, needs: 0, stepsLeft: 0 };

test("Today's headline says what setting up is left, and never that nothing is waiting while there is some", () => {
  assert.equal(daySummary({ ...quiet, stepsLeft: 3 }), "Three setup steps left to get started.");
  assert.equal(daySummary({ ...quiet, stepsLeft: 1, needs: 2 }), "One setup step left to get started, two things for you.");
  assert.equal(daySummary({ ...quiet, stepsLeft: 1, viewings: 2 }), "Two viewings today, one setup step left.");
  assert.equal(daySummary({ ...quiet, stepsLeft: 2, next: "tomorrow at 10:00" }), "No viewings today; next is tomorrow at 10:00, two setup steps left.");
});

test("once an agency is set up, the headline is the day and what's waiting", () => {
  assert.equal(daySummary(quiet), "No viewings booked, nothing waiting on you.");
  assert.equal(daySummary({ ...quiet, viewings: 1, needs: 4 }), "One viewing today, four things for you.");
  assert.equal(daySummary({ ...quiet, viewings: 13, needs: 4, slotsTomorrow: 2 }), "13 viewings today, two slots to fill tomorrow.");
});

test("folded sidebar sections are remembered, and Admin starts folded", () => {
  assert.deepEqual(readClosed(undefined), ["admin"]);
  assert.deepEqual(readClosed(writeClosed([])), []);
  assert.deepEqual(readClosed(writeClosed(["operations", "admin"])), ["operations", "admin"]);
  assert.deepEqual(readClosed("made-up.admin"), ["admin"]);
});
