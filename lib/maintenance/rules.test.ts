import assert from "node:assert/strict";
import { test } from "node:test";

import { stageOf, targetDay, targetStatus } from "./rules";

const at = (s: string) => new Date(s);
const repair = { status: "OPEN", urgency: "URGENT", partnerId: null, assigneeId: null, visitAt: null, createdAt: at("2026-12-01T10:00:00Z"), doneAt: null };

test("a repair's stage comes from who has it and when the visit is", () => {
  const now = at("2026-12-05T12:00:00Z");
  assert.equal(stageOf(repair, now), "ARRANGE");
  assert.equal(stageOf({ ...repair, partnerId: "p" }, now), "WAITING");
  assert.equal(stageOf({ ...repair, assigneeId: "u" }, now), "WAITING");
  assert.equal(stageOf({ ...repair, visitAt: at("2026-12-06T09:00:00Z") }, now), "BOOKED");
  assert.equal(stageOf({ ...repair, visitAt: at("2026-12-04T09:00:00Z") }, now), "CHECK");
  assert.equal(stageOf({ ...repair, status: "DONE", visitAt: at("2026-12-06T09:00:00Z") }, now), "DONE");
});

test("targets count from the day it was reported, UK time", () => {
  assert.equal(targetDay(repair), "2026-12-08");
  // 23:30 UTC in July is already the next day in London.
  assert.equal(targetDay({ urgency: "EMERGENCY", createdAt: at("2026-07-01T23:30:00Z") }), "2026-07-03");
  assert.equal(targetStatus(repair, "2026-12-08").state, "soon");
  assert.equal(targetStatus(repair, "2026-12-09").state, "overdue");
  assert.equal(targetStatus({ ...repair, status: "DONE" }, "2027-01-01").state, "none");
});
