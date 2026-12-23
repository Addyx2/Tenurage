import assert from "node:assert/strict";
import { test } from "node:test";

import { addMonths, CATEGORIES, current, defaultExpiry, KINDS, readRecord, statusOf, type RecordLike } from "./compliance";
import { CERTIFICATES_TEMPLATE, readCertificates, ukDay } from "./compliance-import";

const TODAY = "2026-12-22";
const rec = (r: Partial<RecordLike>): RecordLike => ({ kind: "gas", notNeeded: false, issuedOn: null, expiresOn: null, rating: null, exemptUntil: null, ...r });
const let_ = { status: "LET", region: null };

test("every kind has a page", () => {
  assert.deepEqual(CATEGORIES.flatMap((c) => c.kinds).sort(), Object.keys(KINDS).sort());
});

test("months end on a real day", () => {
  assert.equal(addMonths("2028-02-29", 12), "2029-02-28");
  assert.equal(addMonths("2026-12-31", 2), "2027-02-28");
  assert.equal(addMonths("2027-03-14", -2), "2027-01-14");
});

test("gas: 12 months, and a check up to two months early keeps the old date", () => {
  const old = rec({ issuedOn: "2026-02-10", expiresOn: "2027-02-10" });
  assert.equal(defaultExpiry("gas", "2026-12-22"), "2027-12-22");
  assert.equal(defaultExpiry("gas", "2026-12-22", old), "2028-02-10");
  assert.equal(defaultExpiry("gas", "2026-12-09", old), "2027-12-09");
  assert.equal(defaultExpiry("gas", "2027-02-11", old), "2028-02-11");
});

test("overdue the day after it runs out, and coming up 60 days before", () => {
  const at = (expiresOn: string) => statusOf("gas", rec({ expiresOn }), let_, TODAY).state;
  assert.deepEqual(["2026-12-21", "2026-12-22", "2027-02-20", "2027-02-21"].map(at), ["overdue", "soon", "soon", "ok"]);
  assert.equal(statusOf("gas", null, let_, TODAY).state, "missing");
  assert.equal(statusOf("gas", rec({ notNeeded: true }), let_, TODAY).state, "none");
});

test("an EPC below E needs an exemption that hasn't ended", () => {
  const at = (rating: string, exemptUntil: string | null = null) => statusOf("epc", rec({ kind: "epc", rating, expiresOn: "2030-01-01", exemptUntil }), let_, TODAY).state;
  assert.deepEqual([at("E"), at("F"), at("G", "2026-12-21"), at("F", "2027-01-10"), at("F", "2029-01-01")], ["ok", "overdue", "overdue", "soon", "ok"]);
});

test("the rental register follows the region's dates, for let properties only", () => {
  const at = (status: string, region: string | null, today = TODAY) => statusOf("register", null, { status, region }, today).state;
  assert.equal(at("AVAILABLE", "west-midlands"), "none");
  assert.equal(at("LET", null), "missing");
  assert.equal(at("LET", "west-midlands"), "soon");
  assert.equal(at("LET", "south-west"), "none");
  assert.equal(at("LET", "west-midlands", "2027-03-14"), "soon");
  assert.equal(at("LET", "west-midlands", "2027-03-15"), "overdue");
});

test("an older certificate added for the file doesn't replace the current one", () => {
  const a = rec({ issuedOn: "2026-05-01" });
  const old = rec({ issuedOn: "2025-05-01" });
  const imported = rec({ expiresOn: "2027-01-01" });
  assert.equal(current([a, old]), a);
  assert.equal(current([old, a]), a);
  assert.equal(current([imported, old]), old);
  assert.equal(current([]), null);
});

test("the form: blank expiry, limits, ratings, and a reason when there's nothing to track", () => {
  const read = (kind: Parameters<typeof readRecord>[0], form: Record<string, string>) => readRecord(kind, form, null, TODAY);
  const ok = read("electrical", { issuedOn: "2026-12-01" });
  assert.ok("data" in ok);
  assert.equal(ok.data.expiresOn, "2031-12-01");
  const bad: [Parameters<typeof readRecord>[0], Record<string, string>, RegExp][] = [
    ["gas", { issuedOn: "2026-12-23" }, /future/],
    ["gas", { issuedOn: "2026-02-30" }, /real date/],
    ["gas", { issuedOn: "2026-12-01", expiresOn: "2028-03-01" }, /too long/],
    ["electrical", { issuedOn: "2026-12-01", expiresOn: "2026-11-01" }, /after/],
    ["licence", { issuedOn: "2026-12-01" }, /Licence ends/],
    ["epc", { issuedOn: "2026-12-01" }, /rating/],
    ["gas", { notNeeded: "on" }, /why/],
    ["gas", { issuedOn: "2026-12-01", link: "javascript:alert(1)" }, /https/],
  ];
  for (const [kind, form, reason] of bad) {
    const r = read(kind, form);
    assert.ok("error" in r);
    assert.match(r.error, reason);
  }
});

test("spreadsheet dates are read day first, and bad ones are reported", () => {
  assert.deepEqual(["14/03/2027", "3-2-27", "14 March 2027", "2027-03-14", "31/02/2027", "03/14/2027", "soon"].map(ukDay), ["2027-03-14", "2027-02-03", "2027-03-14", "2027-03-14", null, null, null]);
  const t = readCertificates(CERTIFICATES_TEMPLATE);
  assert.ok("good" in t);
  assert.deepEqual([t.good[0]!.dates, t.good[0]!.rating, t.problems], [{ gas: "2027-03-14", electrical: "2029-09-02", epc: "2031-06-21" }, "C", []]);
  const r = readCertificates("Address,Postcode,CP12,EICR\n1 A St,BS1 1AA,soon,01/02/2028\n2 A St,BS1 1AA,N/A,\n");
  assert.ok("good" in r);
  assert.deepEqual([r.good.length, r.problems.map((p) => p.line)], [1, [2, 3]]);
});
