import assert from "node:assert/strict";
import { test } from "node:test";

import { split } from "./landlords";
import { certain, payerKey, suggest, type Known, type Payable } from "./match";
import { landlordText, ledger, plan, rentDays, rentStatus, tenantText, type Sent } from "./rules";
import { readAmount, readDay, readStatement } from "./statement";

const month = (key: string, amountPence = 185_000) => ({ key, label: "Rent", dueOn: `${key}-01`, amountPence });
const days = { firstDays: 3, secondDays: 8 };

test("payments clear the oldest rent first, and what's over is kept as credit", () => {
  const l = ledger([month("2026-12"), month("2026-11")], 200_000, "2026-12-22");
  assert.deepEqual(l.lines.map((x) => [x.key, x.leftPence]), [["2026-11", 0], ["2026-12", 170_000]]);
  assert.equal(l.owedPence, 170_000);
  assert.equal(ledger([month("2026-12")], 190_000, "2026-12-22").creditPence, 5_000);
});

test("rent falls due once a month, on the last day of a short one", () => {
  assert.deepEqual(rentDays("2027-01-15", "2027-04-01", 31).map((d) => d.dueOn), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(rentDays("2026-12-02", "2026-12-31", 1), []);
});

test("rent is only late once the bank has been read past the day it was due", () => {
  const l = ledger([month("2026-12")], 0, "2026-12-10");
  assert.equal(rentStatus(l, null, "2026-12-10").state, "missing");
  assert.equal(rentStatus(l, "2026-12-01", "2026-12-10").state, "missing");
  assert.deepEqual(rentStatus(l, "2026-12-02", "2026-12-10"), { state: "overdue", label: "£1,850 late, 9 days", date: "2026-12-01" });
  assert.equal(rentStatus(ledger([month("2026-12")], 185_000, "2026-12-10"), null, "2026-12-10").state, "ok");
});

test("two messages a month, then a person, and none on old bank data", () => {
  const l = (today: string) => ledger([month("2026-12")], 0, today);
  const at = (today: string, before: Sent[] = [], checked = today) => plan(l(today), checked, today, days, before);
  assert.equal(at("2026-12-03"), null, "still within the days allowed");
  assert.equal(at("2026-12-04")?.tenant, 1);
  assert.equal(at("2026-12-10", [], "2026-12-05"), null, "the bank was read too long ago");
  const first: Sent = { key: "2026-12-01:TENANT:1", status: "SENT", createdOn: "2026-12-04" };
  assert.equal(at("2026-12-08", [first])?.tenant, null);
  assert.equal(at("2026-12-09", [first])?.tenant, 2);
  assert.equal(at("2026-12-09", [first])?.landlord, true);
  assert.equal(at("2026-12-09", [{ ...first, createdOn: "2026-12-08" }])?.tenant, null, "never two days running");
  assert.equal(at("2026-12-20")?.tenant, 1, "tracking started late: still begins with the first");
  const second: Sent = { key: "2026-12-01:TENANT:2", status: "SENT", createdOn: "2026-12-09" };
  assert.deepEqual(at("2026-12-15", [first, second]), { about: "2026-12-01", tenant: null, landlord: true, team: true });
  assert.equal(plan(ledger([month("2026-12")], 185_000, "2026-12-15"), "2026-12-14", "2026-12-15", days, []), null);
});

test("each month unpaid gets messages of its own", () => {
  const l = ledger([month("2026-11"), month("2026-12")], 0, "2026-12-05");
  const p = plan(l, "2026-12-04", "2026-12-05", days, [{ key: "2026-11-01:TENANT:2", status: "SENT", createdOn: "2026-11-09" }]);
  assert.deepEqual([p?.about, p?.tenant], ["2026-12-01", 1]);
});

test("messages say what's owed, and fit in a text", () => {
  const t = { tenants: "Mrs Grace Lin and Owen Price", street: "3 Ashley Hill", agencyPhone: "0117 496 0000" };
  const one = ledger([month("2026-12")], 0, "2026-12-10");
  assert.match(tenantText(1, t, one), /^Hi Grace and Owen, the rent of £1,850 for 3 Ashley Hill was due on 1 December/);
  assert.match(tenantText(1, t, ledger([month("2026-12")], 85_000, "2026-12-10")), /£1,000 of the rent .* still unpaid/);
  assert.match(tenantText(2, t, ledger([month("2026-11"), month("2026-12")], 0, "2026-12-10")), /£3,700 of rent .* going back to 1 November/);
  for (const s of [1, 2] as const) assert.ok(tenantText(s, t, one).length < 420);
  assert.doesNotMatch(landlordText("late", { name: "Ada", street: t.street, dueOn: "2026-12-01" }, 185_000), /Grace|Owen/);
});

const ashley: Payable = { id: "ashley", tenants: "Grace Lin and Owen Price", address: "3 Ashley Hill, Bristol", postcode: "BS7 9LE", rentPence: 185_000, owedPence: 185_000 };
const cotham: Payable = { id: "cotham", tenants: "Noor Aziz", address: "14 Cotham Grove, Bristol", postcode: "BS6 6AL", rentPence: 185_000, owedPence: 0 };
const who = (payer: string, reference: string, amountPence = 185_000, known: Known = new Map(), all = [ashley, cotham]) => certain(suggest({ payer, reference, amountPence }, all, known))?.tenancyId ?? null;

test("matches by itself only when the amount and something else agree", () => {
  assert.equal(who("LIN G", "RENT"), "ashley");
  assert.equal(who("J SMITH", "3 ashley hill"), "ashley");
  assert.equal(who("J SMITH", "BS66AL 14"), "cotham");
  assert.equal(who("J SMITH", "RENT"), null, "the amount alone fits both");
  assert.equal(who("LIN G", "RENT", 90_000), null, "the wrong amount");
  assert.equal(who("LINDA G", "RENT"), null, "part of a name isn't the name");
  assert.equal(who("LIN G", "14 Cotham Grove"), null, "points two ways");
});

test("remembers who paid before, unless they pay for several", () => {
  const key = payerKey({ payer: "P LIN SENIOR 01DEC", reference: "" });
  assert.equal(key, payerKey({ payer: "P Lin Senior 02JAN", reference: "" }));
  const known: Known = new Map([["bank of dad", new Map([["ashley", new Set([90_000])]])], ["city council", new Map([["ashley", new Set([50_000])], ["cotham", new Set([50_000])]])]]);
  assert.equal(who("Bank of Dad", "", 90_000, known), "ashley");
  assert.equal(who("Bank of Dad", "", 70_000, known), null);
  assert.equal(who("City Council", "", 50_000, known), null);
});

test("reads banks' own statement layouts", () => {
  const lloyds = "Transaction Date,Transaction Type,Sort Code,Account Number,Transaction Description,Debit Amount,Credit Amount,Balance\n02/12/2026,FPI,'11-22-33,12345678,LIN G RENT,,1850.00,5000.00\n03/12/2026,DD,'11-22-33,12345678,WATER,40.00,,4960.00";
  assert.deepEqual(readStatement(lloyds), { payments: [{ on: "2026-12-02", amountPence: 185_000, payer: "LIN G RENT", reference: "" }], from: "2026-12-02", to: "2026-12-03", skipped: 0 });
  const starling = "Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP)\n01/12/2026,Grace Lin,Ashley Hill,FASTER PAYMENT,\"1,850.00\",1850.00\n02/12/2026,Shop,,CARD,-12.50,1837.50";
  const s = readStatement(starling);
  assert.ok("payments" in s);
  assert.deepEqual(s.payments, [{ on: "2026-12-01", amountPence: 185_000, payer: "Grace Lin", reference: "Ashley Hill" }]);
  const nationwide = "\"Account Name:\",\"Client\"\n\"Account Balance:\",\"£10\"\n\n\"Date\",\"Transaction type\",\"Description\",\"Paid out\",\"Paid in\",\"Balance\"\n\"01 Dec 2026\",\"Bank credit\",\"Noor Aziz\",\"\",\"£1,100.00\",\"£1,110.00\"";
  const n = readStatement(nationwide);
  assert.ok("payments" in n && n.payments[0]!.amountPence === 110_000);
  assert.ok("error" in readStatement("a,b\n1,2"));
});

test("reads days and amounts as UK banks write them", () => {
  assert.deepEqual(["01/12/2026", "1 Dec 26", "2026-12-01T09:00", "31/02/2026", "12/31/2026"].map(readDay), ["2026-12-01", "2026-12-01", "2026-12-01", null, null]);
  assert.deepEqual(["£1,850.00", "-20.5", "(20.50)", "+5", "12 DR", "abc"].map(readAmount), [185_000, -2_050, -2_050, 500, -1_200, null]);
});

test("splits rent between owners to the penny", () => {
  assert.deepEqual(split(100_00, [3334, 3333, 3333]), [3334, 3333, 3333]);
  assert.deepEqual(split(101, [5000, 5000]), [51, 50]);
});
