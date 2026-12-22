import assert from "node:assert/strict";
import { test } from "node:test";

import { listingGaps, listingTab } from "./listings";
import { addMonth, isDay, monthGrid, readEvent } from "./month";
import { partnerTrade, readPartner } from "./partners";

test("a month's page is whole weeks from Monday", () => {
  const dec = monthGrid("2026-12"); // starts on a Tuesday, ends on a Thursday
  assert.equal(dec[0], "2026-11-30");
  assert.equal(dec.at(-1), "2027-01-03");
  assert.equal(dec.length, 35);
  assert.equal(monthGrid("2027-02").length, 28); // exactly four weeks
  assert.equal(monthGrid("2026-03").filter((d) => d === "2026-03-29").length, 1); // the clocks change
  assert.equal(addMonth("2026-12", 1), "2027-01");
  assert.equal(addMonth("2026-01", -1), "2025-12");
});

test("days from the address bar are checked", () => {
  assert.ok(isDay("2026-12-22"));
  for (const bad of [undefined, "", "2026-02-30", "tomorrow", "2026-1-1"]) assert.ok(!isDay(bad));
});

test("an appointment is in UK time, and has to end after it starts", () => {
  const base = { title: "Valuation", day: "2026-07-04", from: "10:00", to: "10:45" };
  const ok = readEvent(base);
  assert.ok("data" in ok);
  assert.equal(ok.data.startAt.toISOString(), "2026-07-04T09:00:00.000Z");
  assert.ok("error" in readEvent({ ...base, to: "10:00" }));
  assert.ok("error" in readEvent({ ...base, from: "" }));
  assert.ok("error" in readEvent({ ...base, title: "  " }));
  assert.ok("error" in readEvent({ ...base, day: "2026-02-30" }));
});

test("an all-day one lasts the whole UK day, even when the clocks change", () => {
  const r = readEvent({ title: "Move-in", day: "2026-03-29", allDay: "on" });
  assert.ok("data" in r);
  assert.equal(r.data.endAt.getTime() - r.data.startAt.getTime(), 23 * 3_600_000);
});

test("a partner's phone is kept the way it's texted, and a wrong one is caught", () => {
  const r = readPartner({ name: " Harbour Heating ", kind: "contractor", phone: "07700 900301", areas: "BS6, BS7,," });
  assert.ok("data" in r);
  assert.equal(r.data.name, "Harbour Heating");
  assert.equal(r.data.phone, "+447700900301");
  assert.deepEqual(r.data.areas, ["BS6", "BS7"]);
  const wrong: Record<string, string>[] = [{ name: "" }, { kind: "wizard" }, { phone: "12" }, { email: "nope" }, { website: "javascript:alert(1)" }];
  for (const bad of wrong) assert.ok("error" in readPartner({ name: "X", kind: "other", ...bad }), JSON.stringify(bad));
  assert.equal(partnerTrade({ kind: "referencing", trade: "" }), "Referencing");
});

test("Listings says what an advert lacks", () => {
  assert.deepEqual(listingGaps({ photos: ["https://x.example/1.jpg"], summary: "Nice", features: ["Garden"] }), []);
  assert.deepEqual(listingGaps({ photos: [], summary: " ", features: [] }).map((g) => g.label), ["No photos", "No description", "No features"]);
  assert.deepEqual(["AVAILABLE", "UNDER_OFFER", "LET_AGREED", "LET", "SOLD", "WITHDRAWN"].map(listingTab), ["market", "agreed", "agreed", "off", "off", "off"]);
});
