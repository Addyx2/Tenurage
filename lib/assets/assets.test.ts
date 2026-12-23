import assert from "node:assert/strict";
import { test } from "node:test";

import { poundsLabel } from "@/lib/pounds";
import { readWords } from "@/lib/walkthroughs/shop-page";

import { aboutAsset, sameThing } from "./match";
import { mayBeFor } from "./recalls";
import { ageLabel, backing, coverStatus, isContents, lasts, needs, sums, worthNow } from "./rules";

const today = "2026-12-22";
const thing = (more: object = {}) => ({ name: "Carpet", quantity: 1, pricePence: 50000, priceSource: "shop", boughtOn: "2024-12-22", lifeYears: 5, lifeFrom: "Ada Bell", ...more });

test("worth is worked out as TDS's own example is: a £500 carpet, 2 of its 5 years gone, is £300", () => {
  const w = worthNow(thing(), today);
  assert.ok(w.pence !== null && Math.abs(w.pence - 30000) < 50, String(w.pence));
  assert.equal(worthNow(thing({ boughtOn: "2015-01-01" }), today).pence, 0, "past its life");
  assert.equal(worthNow(thing({ boughtOn: today, quantity: 3 }), today).pence, 150000);
  const w2 = worthNow(thing({ name: "Sofa", pricePence: null, boughtOn: null, lifeYears: null }), today);
  assert.deepEqual(w2, { pence: null, needs: ["its price new", "when it was bought", "how long one lasts"] });
});

test("how long things last comes from the guide, a person or a page, and is never guessed", () => {
  const life = (name: string) => lasts({ name, lifeYears: null, lifeFrom: "" })?.years ?? null;
  assert.deepEqual(["Wool carpet", "Washing machine", "Integrated dishwasher", "Electric oven", "Jute carpet", "Sofa", "Washer dryer"].map(life), [7, 7, 10, 12, 8, null, null]);
  assert.deepEqual(lasts({ name: "Sofa", lifeYears: 9, lifeFrom: "https://www.shop.example/a" }), { years: 9, from: "shop.example", url: "https://www.shop.example/a" });
  assert.deepEqual([ageLabel("2026-12-20", today), ageLabel("2026-11-20", today), ageLabel("2023-12-22", today)], ["New", "1 month old", "3 years old"]);
});

test("totals count each one, and only the landlord's loose things are contents", () => {
  const s = sums([thing({ quantity: 2 }), thing({ priceSource: "typed" }), thing({ pricePence: null, priceSource: null })], today);
  assert.deepEqual([s.count, s.replace, s.checked, s.unpriced, s.valued], [4, 150000, 100000, 1, 2]);
  assert.deepEqual([{ belongsTo: "landlord", fixed: false }, { belongsTo: "landlord", fixed: true }, { belongsTo: "tenant", fixed: false }].map(isContents), [true, false, false]);
});

test("the policy is only said to cover things when every one has a price", () => {
  const s = sums([thing()], today);
  assert.equal(coverStatus(40000, s, poundsLabel).label, "£100 more here than the policy covers");
  assert.equal(coverStatus(50000, s, poundsLabel).state, "ok");
  assert.equal(coverStatus(50000, { ...s, unpriced: 1 }, poundsLabel).state, "soon");
  assert.equal(coverStatus(null, s, poundsLabel).state, "missing");
});

test("needs a service, a guarantee about to end, or a recall", () => {
  const a = { id: "a", name: "Boiler", recallOpen: true, serviceDueOn: "2026-12-01", warrantyUntil: "2027-01-10" };
  assert.deepEqual(needs(a, today).map((n) => n.state), ["overdue", "overdue", "soon"]);
  assert.deepEqual(needs({ ...a, recallOpen: false, serviceDueOn: "2027-06-01", warrantyUntil: "2026-01-01" }, today), []);
});

test("backing says what there is, and an upload isn't a live photo", () => {
  const none = { photoFileId: "f", link: null, serial: "", boughtOn: null, priceSource: "typed", seen: [] };
  assert.ok(backing(none).every((b) => !b.ok));
  assert.ok(backing({ photoFileId: null, link: "x", serial: "1", boughtOn: today, priceSource: "shop", seen: [{ photo: true, locked: true }] }).every((b) => b.ok));
});

test("two records are the same thing only when it's clear", () => {
  const a = (id: string, more: object = {}) => ({ id, name: "Bed", room: "Bedroom 1", brand: "", model: "", ...more });
  const item = { name: "bed ", room: "Bedroom 1", brand: "", model: "" };
  assert.equal(sameThing(item, [a("1"), a("2", { room: "Bedroom 2" })])?.id, "1");
  assert.equal(sameThing(item, [a("1"), a("2")]), null, "two alike");
  assert.equal(sameThing(item, [a("1")], new Set(["1"])), null, "already used");
  assert.equal(sameThing({ ...item, room: "Loft" }, [a("1")]), null, "another room");
  assert.equal(sameThing(item, [a("1", { room: "" })])?.id, "1");
  assert.equal(sameThing({ ...item, brand: "X" }, [a("1", { brand: "Y" })]), null, "another make");
  assert.equal(sameThing({ name: "Tumble dryer", room: "Hall", brand: "Beko", model: "D70" }, [a("1", { name: "Dryer", brand: "beko", model: "d70" })])?.id, "1", "the model says so");
});

test("a repair is about an asset only when one thing fits", () => {
  const list = [{ name: "Combi boiler" }, { name: "Kitchen table" }, { name: "Fridge freezer" }];
  assert.equal(aboutAsset("Boiler won't light", list)?.name, "Combi boiler");
  assert.equal(aboutAsset("Kitchen tap drips", list), null);
  assert.equal(aboutAsset("Freezer door", [...list, { name: "Chest freezer" }]), null);
});

test("a recall needs the make, and its model or the kind of thing", () => {
  const n = (text: string) => ({ title: text, url: `https://www.gov.uk/${text.length}`, on: "2026-01-01", text });
  const all = [n("Product Recall: Beko Condenser Tumble Dryer"), n("Product Recall: Beko fridge"), n("Product Recall: Bekoland dryer"), n("Recall: Beko DC-7112 unit"), n("Other dryer")];
  assert.equal(mayBeFor({ name: "White tumble dryer", brand: "Beko", model: "" }, all).length, 1);
  assert.equal(mayBeFor({ name: "Machine", brand: "BEKO", model: "DC7112" }, all).length, 1);
  assert.equal(mayBeFor({ name: "Tumble dryer", brand: "", model: "DC7112" }, all).length, 0);
});

test("a page's words come without its scripts, and only from the public web", async () => {
  const page = async () => ({ status: 200, html: "<nav>Menu</nav><script>bad()</script><h1>Boiler&nbsp;30</h1><p>Lasts 15 years</p>" });
  assert.match((await readWords("https://shop.example/a", page))!, /Lasts 15 years/);
  assert.doesNotMatch((await readWords("https://shop.example/a", page))!, /bad|Menu/);
  assert.equal(await readWords("http://10.0.0.1/", page), null);
  assert.equal(await readWords("https://shop.example/a", async () => ({ status: 302, location: "http://169.254.169.254/", html: "" })), null);
});
