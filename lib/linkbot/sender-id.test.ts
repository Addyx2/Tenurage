import assert from "node:assert/strict";
import { test } from "node:test";

import { fromName, senderFrom, senderOf, senderProblem, wantsReply } from "./sender-id";

test("an agency's name is cut down to eleven characters people would know it by", () => {
  for (const [agency, id] of [["Foxgloves", "Foxgloves"], ["Demo Lettings", "Demo"], ["Bright & Sons Estates", "BrightSons"], ["Cotham Property Management Ltd", "Cotham"], ["Northumberland Residential", "Northumberl"], ["O'Neill Homes", "ONeillHomes"], ["42", null], ["Bank Estates", "BankEstates"]] as const) assert.equal(senderFrom(agency), id, agency);
});

test("a name has to come from the agency's own, and never be one people are tricked with", () => {
  assert.equal(senderProblem("Cotham PM", "Cotham Property Management"), null);
  for (const [id, agency] of [["Barclays", "Cotham Lettings"], ["HMRC", "HMRC"], ["HMRC Refund", "HMRC Refunds"], ["Halifax", "Halifax Homes"], ["CothamLettings", "Cotham Lettings"], ["C?tham", "Cotham"], ["Co", "Cotham"], ["123", "123 Lets"]] as const) assert.ok(senderProblem(id, agency), id);
  // They've changed the agency's name since choosing it.
  assert.equal(senderOf("Cotham", "Redland Lettings"), "Redland");
  assert.equal(senderFrom("HSBC"), null);
});

test("a text from a name says where to answer and how to stop", () => {
  assert.equal(fromName("Demo Lettings: your keys are ready. Text STOP to opt out.", "Demo Lettings", "07700 900990"), "Your keys are ready.\nTo reply, text 07700 900990, or text it STOP to opt out.");
  const reminder = "Demo Lettings: reminder, your viewing at 14 Cotham Grove is Sat 2 Jan 10:20. Reply if you can't make it.";
  assert.equal(fromName(reminder, "Demo Lettings", "07700 900990"), "Reminder, your viewing at 14 Cotham Grove is Sat 2 Jan 10:20.\nIf you can't make it, text 07700 900990. Text it STOP to opt out.");
  assert.deepEqual([reminder, "The rent is late. Reply here or ring us.", "Your keys are ready."].map(wantsReply), [false, true, false]);
});
