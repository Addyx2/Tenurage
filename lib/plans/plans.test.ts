import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { CHOICES, creditsOf, firstWith, freeForNow, isChoice, meterLimitOf, planOf, PLANS, storageOf } from "./plans";
import { callCost, credits, forwardCost, MARKUP, POUND, talkCost, textCost, textParts, tokensCost } from "./rates";

afterEach(() => {
  for (const k of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CHARGE_AGENCIES"]) delete process.env[k];
});

test("each plan has everything the one before it has, and more of it", () => {
  for (const [i, p] of CHOICES.entries()) {
    const before = CHOICES[i - 1];
    if (!before) continue;
    for (const k of ["price", "people", "properties", "credits", "storageGb"] as const) assert.ok(p[k]! > before[k]!, `${p.name} ${k}`);
    assert.ok(before.features.every((f) => p.features.includes(f)));
  }
});

test("no plan loses money when all its credits are used", () => {
  for (const p of CHOICES) {
    // Card fees, a phone number, and storage kept and opened once a month.
    const costs = p.credits / MARKUP + p.price! * 0.022 + 0.2 + 2 + p.storageGb * 0.074 * 0.8;
    // Even if VAT has to come out of the price.
    assert.ok(p.price! / 1.2 > costs * 1.2, `${p.name}: £${(p.price! / 1.2).toFixed(2)} in, £${costs.toFixed(2)} out`);
  }
});

test("until agencies are charged, every plan stops at the same small amounts and has no meter", () => {
  assert.deepEqual([creditsOf(PLANS.ultra, freeForNow()), storageOf(PLANS.ultra, freeForNow()), meterLimitOf(PLANS.ultra, 900, freeForNow())], [10, 5, 0]);
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", CHARGE_AGENCIES: "2026-12-01" });
  assert.deepEqual([creditsOf(PLANS.ultra, freeForNow()), storageOf(PLANS.ultra, freeForNow()), meterLimitOf(PLANS.ultra, 900, freeForNow())], [250, 500, 900]);
  assert.equal(meterLimitOf(PLANS.mega, null, null), 129, "a first bill is at most double");
  assert.equal(meterLimitOf(PLANS.mega, 0, null), 0, "none is a choice");
});

test("only the plans on sale can be chosen, and an unknown one is the smallest", () => {
  assert.ok(isChoice("mega"));
  for (const k of ["enterprise", "plus", "constructor", null]) assert.equal(isChoice(k), false);
  assert.equal(planOf("constructor").key, "solo");
  assert.equal(firstWith("phone").key, "ultra");
});

test("texts are counted in the parts the network charges for", () => {
  assert.equal(textParts("a".repeat(160)), 1);
  assert.equal(textParts("a".repeat(161)), 2);
  assert.equal(textParts("£".repeat(160)), 1);
  assert.equal(textParts("€".repeat(81)), 2, "a euro takes two places");
  assert.equal(textParts("’".repeat(70)), 1);
  assert.equal(textParts("’".repeat(71)), 2);
  assert.equal(textCost("hello"), 0.056);
});

test("calls are counted by the minute, and an unanswered one is nothing", () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);
  assert.equal(callCost(0), 0);
  close(callCost(61_000), 0.05 + 2 * 0.0305);
  close(callCost(60_000, 30_000), 0.05 + 2 * 0.0305);
  close(forwardCost(60_000), 0.0405);
  close(talkCost(60_000, 0, false), 0.065);
  close(talkCost(60_000, 60_000, false), 0.055 + 0.0305 + 0.02);
  close(talkCost(60_000, 60_000, true), 0.055 + 0.0305);
});

test("credits pay twice what work costs, and never round down", () => {
  assert.equal(credits(1), 1.6 * POUND);
  assert.equal(credits(0.000_000_1), 1);
  assert.equal(tokensCost({ input: 4, output: 20, read: 0.2, write: 5 }, { input: 1_000_000, output: 100_000, read: 1_000_000, write: 0 }), 6.2);
});
