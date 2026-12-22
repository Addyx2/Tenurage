import assert from "node:assert/strict";
import { test } from "node:test";

import { courtBy, depositLimit, earliestPossession, earliestRent, nextRentDay, noticeStatus, tenancyItems, type TenancyDates } from "./rules";

const today = "2026-12-22";
const tenancy: TenancyDates = { rent: 1450, rentDay: 1, rentChangedOn: null, startOn: "2026-06-01", endOn: null, rightToRentOn: "2026-05-20", rightToRentUntil: null, termsOn: "2026-05-20", depositPence: 167300, depositOn: "2026-05-28", protectedOn: "2026-06-03", depositInfoOn: "2026-06-03" };
const state = (t: Partial<TenancyDates>, key: string, on = today) => tenancyItems({ ...tenancy, ...t }, on).find((i) => i.key === key)?.status.state;

test("a tenancy with everything done has nothing due", () => {
  assert.deepEqual(tenancyItems(tenancy, today).map((i) => i.status.state), ["ok", "ok", "ok", "ok"]);
  assert.deepEqual(tenancyItems({ ...tenancy, protectedOn: null, endOn: "2026-12-21" }, today), []);
});

test("a deposit is protected, and the tenant told, within 30 days of getting it", () => {
  const open = { protectedOn: null, depositInfoOn: null, depositOn: "2026-12-01" };
  assert.equal(tenancyItems({ ...tenancy, ...open }, today).find((i) => i.key === "protect")!.status.date, "2026-12-31");
  assert.equal(state(open, "protect", "2026-12-31"), "soon");
  assert.equal(state(open, "depositInfo", "2027-01-01"), "overdue");
  assert.equal(state({ depositPence: 0 }, "protect"), "none");
  assert.equal(state({ depositPence: null }, "protect"), "missing");
  assert.equal(state({ depositOn: null, startOn: "2027-01-10" }, "protect"), "none");
});

test("the deposit limit is five weeks' rent, six from £50,000 a year", () => {
  assert.equal(depositLimit(1450), 167307);
  assert.equal(depositLimit(4166), 480692);
  assert.equal(depositLimit(4200), 581538);
  assert.equal(state({ depositPence: 170000 }, "limit"), "overdue");
  assert.equal(state({ depositPence: 167307 }, "limit"), undefined);
});

test("right to rent: before it starts, and again before a time limit runs out", () => {
  assert.equal(state({ rightToRentOn: null }, "rightToRent"), "missing");
  assert.equal(state({ rightToRentOn: null, startOn: "2027-01-10" }, "rightToRent"), "soon");
  assert.equal(state({ rightToRentUntil: "2027-02-01" }, "rightToRent"), "soon");
  assert.equal(state({ rightToRentUntil: "2026-12-21" }, "rightToRent"), "overdue");
  assert.equal(state({ rightToRentUntil: "2028-02-01" }, "rightToRent"), "ok");
});

test("tenancies from before May 2026 needed the Information Sheet by the 31st", () => {
  assert.equal(state({ startOn: "2024-03-01", termsOn: null }, "terms"), "overdue");
  assert.equal(state({ startOn: "2024-03-01", termsOn: "2026-05-10" }, "terms"), "ok");
  assert.equal(state({ termsOn: null }, "terms"), "missing");
});

test("a notice to leave runs for its longest ground", () => {
  assert.equal(earliestPossession(["8"], today, "2024-01-01"), "2027-01-19");
  assert.equal(earliestPossession(["8", "1A"], today, "2024-01-01"), "2027-04-22");
  assert.equal(earliestPossession(["14"], today, "2024-01-01"), today);
  assert.equal(earliestPossession(["12"], today, "2024-01-01"), "2027-01-05");
  // Selling and moving in can't end a tenancy in its first year.
  assert.equal(earliestPossession(["1"], today, "2026-11-01"), "2027-11-01");
  assert.equal(earliestPossession(["8"], today, "2026-11-01"), "2027-01-19");
});

test("rent goes up after two months' notice, a year on from the start and the last rise", () => {
  assert.equal(earliestRent({ startOn: "2024-01-01", rentChangedOn: null }, today), "2027-02-22");
  assert.equal(earliestRent({ startOn: "2026-06-01", rentChangedOn: null }, today), "2027-06-01");
  assert.equal(earliestRent({ startOn: "2024-01-01", rentChangedOn: "2026-09-01" }, today), "2027-09-01");
  assert.equal(nextRentDay("2027-02-22", 1), "2027-03-01");
  assert.equal(nextRentDay("2027-02-22", 31), "2027-02-28");
  assert.equal(nextRentDay("2027-12-15", 5), "2028-01-05");
});

test("a notice to leave has to reach court within a year", () => {
  const n = { kind: "POSSESSION", status: "OPEN", servedOn: "2026-06-01", effectiveOn: "2026-10-01" };
  assert.equal(courtBy(n.servedOn), "2027-06-01");
  assert.equal(noticeStatus(n, "2026-09-01").state, "ok");
  assert.equal(noticeStatus(n, "2026-12-01").date, "2027-06-01");
  assert.equal(noticeStatus(n, "2027-06-02").state, "overdue");
  assert.equal(noticeStatus({ ...n, status: "WITHDRAWN" }, "2027-06-02").state, "none");
});
