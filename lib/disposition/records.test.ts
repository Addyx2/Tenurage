import assert from "node:assert/strict";
import { test } from "node:test";

import { dealDates, ownerOf, tenancyDates, tenancyFrom, termsFor } from "./records";

const today = "2026-12-22";

test("a sale shows its days in order, and leaves out what nobody recorded", () => {
  const sale = { market: "SALE", offeredOn: "2026-08-01", acceptedOn: "2026-08-03", closedOn: "2026-11-20", steps: { exchanged: "2026-11-06" } };
  assert.deepEqual(dealDates(sale, today).map((d) => d.label), ["Offer in", "Agreed", "Exchanged", "Completed"]);
  assert.deepEqual(dealDates({ ...sale, steps: {} }, today).map((d) => d.label), ["Offer in", "Agreed", "Completed"]);
});

test("a let goes by its tenancy once there is one", () => {
  const let_ = { market: "LET", offeredOn: "2026-11-01", acceptedOn: "2026-11-02", closedOn: "2026-12-01", steps: { signed: "2026-11-10" } };
  assert.deepEqual(dealDates(let_, today).at(-1), { label: "Moved in", day: "2026-12-01" });
  assert.deepEqual(dealDates({ ...let_, tenancy: { startOn: "2027-01-04", endOn: null } }, today).at(-1), { label: "Moves in", day: "2027-01-04" });
  assert.deepEqual(dealDates({ ...let_, tenancy: { startOn: "2026-12-03", endOn: "2026-12-20" } }, today).at(-1), { label: "Moved out", day: "2026-12-20" });
});

test("a let without an offer starts from the first thing recorded on it", () => {
  const t = { startOn: "2026-12-31", endOn: null, depositOn: "2026-12-18", rightToRentOn: "2026-12-19" };
  assert.equal(tenancyFrom(t), "2026-12-18");
  assert.equal(tenancyFrom({ ...t, depositOn: null, rightToRentOn: null }), "2026-12-31");
  assert.deepEqual(tenancyDates(t, today).map((d) => d.label), ["Deposit in", "Right to rent checked", "Moves in"]);
});

test("paperwork on a home let twice goes with the right let", () => {
  const second = { id: 2, from: "2026-06-01" };
  const first = { id: 1, from: "2025-01-10" };
  const whose = (day: string) => ownerOf([second, first], day)?.id;
  assert.equal(whose("2025-02-01"), 1);
  assert.equal(whose("2026-05-31"), 1);
  assert.equal(whose("2026-06-01"), 2);
  assert.equal(whose("2024-12-01"), 1, "from before either: the first");
  assert.equal(ownerOf([], today), null);
});

test("the terms are the ones in force when it was made, for that kind of deal", () => {
  const terms = [
    { id: "old", sale: false, startOn: "2024-01-01", endedOn: "2025-12-31" },
    { id: "now", sale: false, startOn: "2026-01-01", endedOn: null },
    { id: "sale", sale: true, startOn: "2026-01-01", endedOn: null },
  ];
  assert.equal(termsFor(terms, { market: "LET", from: "2025-03-01", madeOn: "2025-04-01" })?.id, "old");
  assert.equal(termsFor(terms, { market: "LET", from: "2026-03-01", madeOn: "2026-04-01" })?.id, "now");
  assert.equal(termsFor(terms, { market: "SALE", from: "2026-03-01", madeOn: "2026-04-01" })?.id, "sale");
  assert.equal(termsFor(terms, { market: "SALE", from: "2025-03-01", madeOn: "2025-04-01" }), null);
});
