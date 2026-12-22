import assert from "node:assert/strict";
import { test } from "node:test";

import { couldBeSame, joinUp, type Held } from "./match";

const now = new Date("2026-12-22T12:00:00Z");
const held = (h: Partial<Held>): Held => ({ type: "contact", id: "1", name: "", phone: null, email: null, role: "Enquirer", group: "enquiring", href: "", lastAt: now, reviewed: true, stopped: false, marketingAt: null, marketingHow: "", ...h });

test("names that fit each other", () => {
  assert.ok(couldBeSame("Grace", "Grace Lin and Owen Price"));
  assert.ok(couldBeSame("", "Grace Lin"));
  assert.ok(couldBeSame("grace  LIN", "Grace Lin"));
  assert.ok(!couldBeSame("Owen Lin", "Grace Lin"));
});

test("one person's records are joined by number or email, and two people sharing a number aren't", () => {
  const people = joinUp([
    held({ type: "applicant", id: "a", name: "Priya Shah", phone: "+447700900102", email: "Priya@example.com" }),
    held({ type: "landlord", id: "l", name: "Priya Shah", email: "priya@example.com" }),
    held({ type: "tenancy", id: "t", name: "Dev Shah", phone: "+447700900102" }),
    held({ id: "c", phone: "+447700900102" }),
    held({ id: "d", name: "Priya Shah" }),
  ]);
  assert.deepEqual(people.map((p) => p.held.map((h) => h.id)), [["a", "l", "c"], ["t"], ["d"]]);
  assert.equal(people[0]!.key, "applicant-a");
});

test("someone is due a check after a year without contact, unless a record has to be kept", () => {
  const old = new Date("2025-12-01T00:00:00Z");
  const due = (...h: Partial<Held>[]) => joinUp(h.map((x) => held({ phone: "+447700900100", ...x })), now)[0]!.due;
  assert.ok(due({ lastAt: old }));
  assert.ok(!due({ lastAt: new Date("2026-01-05T00:00:00Z") }));
  assert.ok(!due({ lastAt: old }, { lastAt: now }));
  assert.ok(!due({ lastAt: old }, { type: "tenancy", lastAt: old, reviewed: false }));
});
