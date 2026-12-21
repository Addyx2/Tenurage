import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeCsv, parseCsv } from "./csv";
import { amount, readApplicants, readProperties, TEMPLATES } from "./import";

test("CSV: quotes, commas and new lines in cells, semicolons, a byte-order mark", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"1, High St","say ""hi""\nthere"\r\n\r\n,\r\n'), [["a", "b"], ["1, High St", 'say "hi"\nthere']]);
  assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  assert.equal(decodeCsv(new Uint8Array([0xa3, 0x35]).buffer), "£5");
});

test("amounts as people type them", () => {
  assert.deepEqual(["£1,450 pcm", "325000", "£325k", "£1.2m", "£300 pw", "£12,000 per annum", "POA", "1000-1500"].map(amount), [1450, 325000, 325000, 1200000, 1300, 1000, null, null]);
});

test("the templates import cleanly", () => {
  for (const r of [readApplicants(TEMPLATES.applicants, "SALE"), readProperties(TEMPLATES.properties, "SALE")]) {
    assert.ok("good" in r);
    assert.equal(r.good.length, 1);
    assert.equal(r.problems.length, 0);
    assert.equal(r.good[0]!.data.market, "LET");
  }
});

test("another system's headings, Excel's missing 0, and bad rows reported by number", () => {
  const r = readApplicants("Applicant Name,Mobile Phone,Max Rent,Beds,Location\nMs Ann Lee,7700900123,£1500,2,BS6; Clifton\nBob Ray,not known,900,1,\nCy Dee,07700 900124,ask,1,", "LET");
  assert.ok("good" in r);
  assert.deepEqual([r.good[0]!.data.firstName, r.good[0]!.data.lastName, r.good[0]!.data.phone, r.good[0]!.data.areas], ["Ann", "Lee", "+447700900123", ["BS6", "Clifton"]]);
  assert.deepEqual(r.problems.map((p) => p.line), [3, 4]);
  assert.match(r.problems[1]!.reason, /budget/);
});

test("a file without the columns it needs says which", () => {
  const r = readProperties("Address,Rent\n1 High St,900", "LET");
  assert.ok("error" in r);
  assert.match(r.error!, /postcode/i);
});
