import assert from "node:assert/strict";
import { test } from "node:test";

import { homeState } from "./managed";

const today = "2026-12-22";
const home = (status: string, ...tenancies: { startOn: string; endOn: string | null }[]) => homeState({ market: "LET", status, tenancies }, today);

test("a home is let while someone's tenancy is running, whatever its status says", () => {
  assert.deepEqual([home("AVAILABLE", { startOn: "2025-01-01", endOn: null })].map((h) => [h.let, h.label]), [[true, "Let"]]);
  assert.equal(home("LET", { startOn: "2025-01-01", endOn: today }).label, "Leaving 22 Dec 2026", "their last day still counts");
});

test("the tenancy running now comes before the next one", () => {
  const next = { startOn: "2027-01-05", endOn: null };
  assert.equal(home("LET", next, { startOn: "2025-01-01", endOn: "2026-12-31" }).tenancy?.startOn, "2025-01-01");
  const moving = home("LET_AGREED", next);
  assert.deepEqual([moving.let, moving.label], [false, "Moving in 5 Jan 2027"]);
});

test("a let that has ended leaves the home empty; one never recorded is asked for", () => {
  const empty = home("LET", { startOn: "2025-01-01", endOn: "2026-12-01" });
  assert.deepEqual([empty.let, empty.label], [false, "Empty since 1 Dec 2026"]);
  assert.deepEqual([home("LET").let, home("LET").label], [true, "Let, no tenancy recorded"]);
  assert.equal(home("AVAILABLE").label, "To let");
  assert.equal(home("WITHDRAWN").label, "Off the market");
});
