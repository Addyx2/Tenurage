import assert from "node:assert/strict";
import { test } from "node:test";

import { toPence, toPounds, poundsLabel } from "../pounds";
import { nextOn, offerProblem, STEPS, workingDaysAfter } from "./rules";

const deal = { market: "SALE", stage: "OFFERED", offeredOn: "2026-12-18", toldOn: null, steps: {} };

test("two working days skip the weekend", () => {
  assert.equal(workingDaysAfter("2026-12-18", 2), "2026-12-22");
  assert.equal(workingDaysAfter("2026-12-19", 2), "2026-12-22");
  assert.equal(workingDaysAfter("2026-12-14", 2), "2026-12-16");
});

test("what's next on a deal", () => {
  assert.equal(nextOn(deal, "2026-12-22")?.state, "soon");
  assert.equal(nextOn(deal, "2026-12-23")?.state, "overdue");
  assert.equal(nextOn({ ...deal, toldOn: "2026-12-18" }, "2026-12-23")?.label, "Waiting for the seller");
  const agreed = { ...deal, market: "LET", stage: "ACCEPTED", toldOn: "2026-12-18" };
  assert.equal(nextOn(agreed, "2026-12-22")?.label, "Next: holding deposit taken");
  assert.equal(nextOn({ ...agreed, steps: { holding: "2026-12-01" } }, "2026-12-16")?.date, "2026-12-16");
  assert.equal(nextOn({ ...agreed, steps: { holding: "2026-12-01" } }, "2026-12-17")?.state, "overdue");
  assert.equal(nextOn({ ...agreed, steps: Object.fromEntries(STEPS.LET.map((s) => [s.key, "2026-12-20"])) }, "2026-12-22")?.label, "Ready to finish");
  assert.equal(nextOn({ ...deal, stage: "COMPLETED" }, "2026-12-22"), null);
});

test("rent can't go over the advertised rent; a sale can go over the asking price", () => {
  assert.match(offerProblem("LET", 1500, 1450)!, /£1,450/);
  assert.equal(offerProblem("LET", 1450, 1450), null);
  assert.equal(offerProblem("SALE", 300000, 250000), null);
});

test("money as people type it", () => {
  assert.equal(toPence("£1,250.50"), 125050);
  assert.equal(toPence("85"), 8500);
  assert.equal(toPence("abc"), null);
  assert.equal(toPounds("£228,000"), 228000);
  assert.equal(toPounds("0"), null);
  assert.equal(poundsLabel(125050), "£1,250.50");
  assert.equal(poundsLabel(125000), "£1,250");
});
