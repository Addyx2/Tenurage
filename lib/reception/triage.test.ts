import assert from "node:assert/strict";
import { test } from "node:test";

import { propertyMentioned, triage } from "./triage";

const is = (message: string, pick: string, kind: string, urgent = false) => {
  const t = triage(message);
  assert.deepEqual([t.pick, t.kind, t.urgent], [pick, kind, urgent], `${message} → ${JSON.stringify(t)}`);
};

test("the assistant gets what Tenurage's records can answer", () => {
  is("Hi, can I book a viewing of 14 Cotham Grove on Saturday?", "AI", "viewing");
  is("Can I view 14 Cotham Grove?", "AI", "viewing");
  is("We'd love to see 3 Ashley Hill", "AI", "viewing");
  is("Is the flat on Gloucester Road still available?", "AI", "question");
  is("Do you allow pets?", "AI", "question");
  is("We're looking for a 2 bed in BS6 up to £1500", "AI", "search");
  is("Does it have a fireplace and is there a garden?", "AI", "question");
});

test("Teamline gets anything that needs a person", () => {
  is("I'd like to offer £230,000", "TEAM", "offer");
  is("I want to make a complaint about the viewing", "TEAM", "complaint");
  is("The boiler is making a noise", "TEAM", "repair");
  is("The kitchen tap at 1 Quay Street is dripping badly", "TEAM", "repair");
  is("I'm thinking of selling my house, can you do a valuation?", "TEAM", "valuation");
  is("When do I get my deposit back?", "TEAM", "other");
  is("Need to cancel my viewing tomorrow", "TEAM", "cancellation");
  is("The dishwasher isn\u2019t working", "TEAM", "repair");
  is("Is the rent negotiable?", "TEAM", "offer");
  is("Hello", "TEAM", "other");
  assert.equal(triage("Can someone call me about a viewing?").pick, "TEAM");
});

test("danger is urgent, whatever else it says", () => {
  is("There's a smell of gas in the flat", "TEAM", "repair", true);
  is("We have no heating or hot water", "TEAM", "repair", true);
  assert.equal(triage("Water flooding through while I was booking a viewing").urgent, true);
});

test("a message already sorted by Swarmp Push keeps its kind and goes to a person", () => {
  assert.deepEqual([triage("£1,350?", "offer").kind, triage("£1,350?", "offer").pick], ["offer", "TEAM"]);
  assert.equal(triage("Is there a viewing slot?", "question").pick, "TEAM");
});

test("finds the property they mean, and never guesses between two", () => {
  const ours = [{ address: "14 Cotham Grove, Bristol" }, { address: "3 Ashley Hill, Bristol" }, { address: "5 Ashley Hill, Bristol" }];
  assert.equal(propertyMentioned("Is 14 Cotham Grove free?", ours), ours[0]);
  assert.equal(propertyMentioned("the cotham grove flat", ours), ours[0]);
  assert.equal(propertyMentioned("114 Cotham Grove", ours), null);
  assert.equal(propertyMentioned("the house on Ashley Hill", ours), null);
  assert.equal(propertyMentioned("3 Ashley Hill please", ours), ours[1]);
});
