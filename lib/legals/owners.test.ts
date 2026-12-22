import assert from "node:assert/strict";
import { test } from "node:test";

import { readAgreement, readLandlord, readMatter, readOwnership } from "./owner-forms";
import { agreementItems, evenShares, landlordItems, leaseYears, matterStatus, ownershipItems, percent, toBp } from "./owners";

const today = "2026-12-22";
const state = (items: { key: string; status: { state: string } }[], key: string) => items.find((i) => i.key === key)?.status.state;
const row = (landlordId: string, share = "") => ({ landlordId, share });

test("shares always add up to the whole property", () => {
  for (const n of [1, 2, 3, 6]) assert.equal(evenShares(n).reduce((a, b) => a + b, 0), 10_000);
  const three = readOwnership({}, [row("a"), row("b"), row("c"), row("")], today);
  assert.deepEqual(three.owners?.map((o) => o.shareBp), [3334, 3333, 3333]);
  const split = readOwnership({ held: "COMMON" }, [row("a", "66.67"), row("b", "33.33%")], today);
  assert.deepEqual(split.owners?.map((o) => o.shareBp), [6667, 3333]);
  assert.match(readOwnership({ held: "COMMON" }, [row("a", "60"), row("b", "30")], today).error!, /90%/);
  assert.ok(readOwnership({ held: "COMMON" }, [row("a", "100"), row("b", "0")], today).error);
  assert.ok(readOwnership({ held: "COMMON" }, [row("a", "50"), row("b")], today).error);
  assert.ok(readOwnership({ held: "JOINT" }, [row("a", "60"), row("b", "40")], today).error);
  assert.ok(readOwnership({}, [row("a"), row("a")], today).error);
  assert.ok(readOwnership({}, [row("")], today).error);
});

test("one owner has all of it, whatever was typed", () => {
  const r = readOwnership({ held: "COMMON" }, [row("a", "40")], today);
  assert.equal(r.data?.held, "SOLE");
  assert.deepEqual(r.owners, [{ landlordId: "a", shareBp: 10_000 }]);
});

test("lease details are dropped once it isn't leasehold", () => {
  const r = readOwnership({ tenure: "FREEHOLD", leaseEndsOn: "2090-01-01", freeholder: "Avon Estates", freeholderConsent: "GIVEN" }, [row("a")], today);
  assert.equal(r.data?.leaseEndsOn, null);
  assert.equal(r.data?.freeholder, "");
  assert.equal(r.data?.freeholderConsent, null);
});

test("percentages", () => {
  assert.equal(toBp("12"), 1200);
  assert.equal(toBp("14.4%"), 1440);
  assert.equal(toBp("101"), null);
  assert.equal(toBp("1.234"), null);
  assert.equal(percent(1440), "14.4%");
  assert.equal(leaseYears("2090-12-21", today), 63);
  assert.equal(leaseYears("2090-12-22", today), 64);
});

test("a landlord abroad has tax taken off only when the agency collects their rent", () => {
  const l = { kind: "PERSON", identityOn: null, abroad: true, taxApproval: "" };
  assert.equal(state(landlordItems(l, true), "tax"), "missing");
  assert.equal(state(landlordItems(l, false), "tax"), "none");
  assert.equal(state(landlordItems({ ...l, taxApproval: "NA123" }, true), "tax"), "ok");
  assert.equal(state(landlordItems({ ...l, abroad: false }, true), "tax"), undefined);
  assert.equal(state(landlordItems(l, true), "identity"), "missing");
});

test("consents are only for lets, and the freeholder's only for leaseholds", () => {
  const o = { market: "LET", tenure: "LEASEHOLD", provedOn: null, lenderConsent: "ASKED", freeholderConsent: null };
  assert.equal(state(ownershipItems(o), "lender"), "soon");
  assert.equal(state(ownershipItems(o), "freeholder"), "missing");
  assert.equal(state(ownershipItems({ ...o, tenure: "FREEHOLD" }), "freeholder"), undefined);
  assert.deepEqual(ownershipItems({ ...o, market: "SALE" }).map((i) => i.key), ["proof"]);
});

test("an agreement: unsigned, time to cancel, fixed period, ended", () => {
  const a = { signedOn: null, canCancel: true, startOn: "2026-12-01", fixedUntil: null, endedOn: null };
  assert.equal(state(agreementItems(a, today), "signed"), "overdue");
  assert.equal(state(agreementItems({ ...a, startOn: "2027-01-05" }, today), "signed"), "soon");
  // Signed on the 8th, so the 22nd is the last of the 14 days.
  assert.equal(state(agreementItems({ ...a, signedOn: "2026-12-08" }, today), "cancel"), "soon");
  assert.equal(state(agreementItems({ ...a, signedOn: "2026-12-07" }, today), "cancel"), undefined);
  assert.equal(state(agreementItems({ ...a, signedOn: "2026-12-08", canCancel: false }, today), "cancel"), undefined);
  assert.equal(state(agreementItems({ ...a, fixedUntil: "2027-01-30" }, today), "fixed"), "soon");
  assert.equal(state(agreementItems({ ...a, fixedUntil: "2027-11-30" }, today), "fixed"), "ok");
  assert.equal(state(agreementItems({ ...a, fixedUntil: "2026-12-10" }, today), "fixed"), undefined);
  assert.deepEqual(agreementItems({ ...a, endedOn: "2026-12-21" }, today), []);
});

test("the agreement form", () => {
  const v = { kind: "MANAGED", startOn: "2026-12-01", fee: "14.4", feeFixed: "£350", repairLimit: "250" };
  const r = readAgreement(v, "LET", today);
  assert.equal(r.data?.feeBp, 1440);
  assert.equal(r.data?.feePence, 35_000);
  assert.equal(r.data?.repairLimitPence, 25_000);
  assert.equal(readAgreement({ ...v, kind: "LET_ONLY" }, "LET", today).data?.repairLimitPence, null);
  assert.ok(readAgreement(v, "SALE", today).error);
  assert.ok(readAgreement({ ...v, kind: "toString" }, "LET", today).error);
  assert.ok(readAgreement({ ...v, signedOn: "2026-12-23" }, "LET", today).error);
  assert.ok(readAgreement({ ...v, fixedUntil: "2026-11-01" }, "LET", today).error);
});

test("the landlord form", () => {
  const v = { kind: "COMPANY", name: "Cross Homes Ltd", companyNumber: "1234567", phone: "07700 900202" };
  assert.equal(readLandlord(v, today).data?.companyNumber, "01234567");
  assert.equal(readLandlord(v, today).data?.phone, "+447700900202");
  assert.equal(readLandlord({ ...v, kind: "PERSON" }, today).data?.companyNumber, null);
  assert.equal(readLandlord({ ...v, taxApproval: "NA1" }, today).data?.taxApproval, "");
  assert.ok(readLandlord({ ...v, companyNumber: "12" }, today).error);
  assert.ok(readLandlord({ ...v, identityOn: "2026-12-23" }, today).error);
  assert.ok(readLandlord({ ...v, name: "" }, today).error);
});

test("other legal records", () => {
  assert.equal(matterStatus({ nextOn: "2026-12-21", closedOn: null }, today).state, "overdue");
  assert.equal(matterStatus({ nextOn: today, closedOn: null }, today).state, "soon");
  assert.equal(matterStatus({ nextOn: "2026-12-21", closedOn: today }, today).state, "none");
  assert.ok(readMatter({ kind: "court", title: "Claim", link: "javascript:alert(1)" }).error);
  assert.ok(readMatter({ kind: "court", title: "Claim" }).data);
});
