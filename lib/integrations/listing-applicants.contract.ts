import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { saveApplicant } from "@/lib/applicants";
import { prisma } from "@/lib/db";
import { couldSuit, interestedIn, onAListing, setOnListing } from "@/lib/listing-applicants";
import type { Actor } from "@/lib/swarmp/action";
import { addDays, londonDay, londonTime } from "@/lib/time";

// Who's on each listing, against a real database.

let by: Actor;
let other: Actor;
let flat = "";
let house = "";
const people: Record<string, string> = {};
const DAY = 86_400_000;

async function office(name: string): Promise<Actor> {
  const { id: agencyId } = await prisma.agency.create({ data: { name, slug: `${name.toLowerCase()}-${Date.now()}` } });
  const u = await prisma.user.create({ data: { agencyId, email: `${name.toLowerCase()}-${Date.now()}@contract.test`, passwordHash: "x", firstName: "Sam", lastName: name, role: "ADMIN" } });
  return { id: u.id, email: u.email, agencyId, firstName: "Sam", lastName: name, role: "ADMIN" };
}
const on = async (propertyId: string) => (await interestedIn(by.agencyId, [propertyId])).get(propertyId)!;

before(async () => {
  by = await office("Listed");
  other = await office("Elsewhere");
  const agencyId = by.agencyId;
  const property = (address: string, market: string) => prisma.property.create({ data: { agencyId, address, postcode: "BS6 6AL", market, bedrooms: 2, price: market === "LET" ? 1400 : 300_000 } });
  flat = (await property("1 Test Street, Bristol", "LET")).id;
  house = (await property("2 Test Street, Bristol", "SALE")).id;
  for (const [i, first] of ["Offers", "Books", "Views", "Enquires", "Texted", "Matches", "Archived", "Cancels"].entries()) {
    people[first] = (await prisma.applicant.create({ data: { agencyId, firstName: first, lastName: "Person", market: "LET", minBedrooms: 1, maxPrice: 1500, phone: `+44770090080${i}`, ...(first === "Archived" ? { status: "ARCHIVED" } : {}) } })).id;
  }
  const viewing = (who: string, days: number, status: string) => prisma.viewing.create({ data: { agencyId, propertyId: flat, applicantId: people[who]!, startAt: new Date(Date.now() + days * DAY), endAt: new Date(Date.now() + days * DAY + 1_200_000), status } });
  await viewing("Offers", -3, "DONE");
  await viewing("Views", -2, "DONE");
  await viewing("Archived", -2, "DONE");
  await viewing("Cancels", 2, "CANCELLED");
  await prisma.viewing.create({ data: { agencyId, propertyId: flat, applicantId: people.Books!, startAt: londonTime(addDays(londonDay(), 3), "10:00")!, endAt: londonTime(addDays(londonDay(), 3), "10:20")!, status: "BOOKED" } });
  await prisma.deal.create({ data: { agencyId, propertyId: flat, applicantId: people.Offers!, market: "LET", name: "Offers Person", amount: 1400, offeredOn: new Date() } });
  await prisma.deal.create({ data: { agencyId, propertyId: flat, market: "LET", name: "Someone", amount: 1300, stage: "DECLINED", offeredOn: new Date() } });
  const campaign = await prisma.viewingCampaign.create({ data: { agencyId, propertyId: flat, status: "DONE" } });
  await prisma.viewingInvite.create({ data: { campaignId: campaign.id, applicantId: people.Texted!, code: "1111" } });
  const enquiry = (data: object) => prisma.enquiry.create({ data: { agencyId, propertyId: flat, source: "phone", message: "Hello", kind: "viewing", ...data } });
  await enquiry({ applicantId: people.Enquires! });
  await enquiry({ applicantId: people.Views! });
  await enquiry({ name: "New Caller", phone: "+447700900899" });
  await enquiry({ name: "New Caller", phone: "+447700900899", kind: "question" });
  await enquiry({ name: "Leaky Tap", phone: "+447700900898", kind: "repair" });
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [by.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
});

test("a listing has everyone who offered, viewed or enquired, once each, keenest first", async () => {
  const rows = await on(flat);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.name), ["Offers Person", "Books Person", "Views Person"]);
  assert.deepEqual(rows.slice(3).map((r) => r.name).sort(), ["Cancels Person", "Enquires Person", "New Caller"]);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.how), ["Offered £1,400 pcm", rows[1]!.how, "Viewed"]);
  assert.match(rows[1]!.how, /^Viewing .* 10:00$/);
  const caller = rows.find((r) => r.name === "New Caller")!;
  assert.equal(caller.applicantId, null);
  assert.match(caller.href, /^\/reception\//);
  assert.ok(caller.enquiryId);
  assert.deepEqual(await on(house), []);
});

test("being texted about it isn't interest, but they could suit it", async () => {
  const active = await prisma.applicant.findMany({ where: { agencyId: by.agencyId, status: "ACTIVE" } });
  const p = await prisma.property.findUniqueOrThrow({ where: { id: flat } });
  assert.deepEqual(couldSuit(p, active, await on(flat)).map((a) => a.firstName).sort(), ["Matches", "Texted"]);
});

test("the office can put someone on and take them off, but not someone who's there by themselves", async () => {
  assert.ok((await setOnListing(by, flat, people.Matches!, true)).ok);
  assert.ok((await setOnListing(by, flat, people.Matches!, true)).ok);
  const row = (await on(flat)).filter((r) => r.name === "Matches Person");
  assert.equal(row.length, 1);
  assert.ok(row[0]!.byHand);
  const refused = await setOnListing(by, flat, people.Matches!, false);
  assert.ok(!refused.ok && /only listing/.test(refused.error), "nobody is left without a listing");
  const second = await prisma.property.create({ data: { agencyId: by.agencyId, address: "3 Test Street", postcode: "BS6 6AL", market: "LET", bedrooms: 1, price: 900 } });
  assert.ok((await setOnListing(by, second.id, people.Matches!, true)).ok);
  assert.ok((await setOnListing(by, flat, people.Matches!, false)).ok);
  assert.ok(!(await on(flat)).some((r) => r.name === "Matches Person"));
  assert.ok(!(await setOnListing(by, flat, people.Views!, false)).ok);
  assert.ok(!(await setOnListing(by, house, people.Matches!, true)).ok, "a renter on a sale");
  assert.ok(!(await setOnListing(by, flat, people.Archived!, true)).ok);
  assert.ok(!(await setOnListing(other, flat, people.Matches!, true)).ok, "another agency");
  assert.deepEqual((await interestedIn(other.agencyId, [flat])).get(flat), []);
});

test("someone added from a listing goes on it, if they want that kind of place", async () => {
  const values = { firstName: "Fresh", lastName: "Face", phone: "07700 900811", minBedrooms: "1", maxPrice: "1600", listingId: flat };
  assert.ok(!(await saveApplicant(by, { ...values, market: "SALE" })).ok);
  assert.ok((await saveApplicant(by, { ...values, market: "LET" })).ok);
  assert.equal((await on(flat)).find((r) => r.name === "Fresh Face")?.how, "Interested");
  assert.ok(!(await saveApplicant(other, { ...values, market: "LET" })).ok, "another agency's listing");
  const { listingId: _l, ...none } = values;
  assert.ok(!(await saveApplicant(by, { ...none, phone: "07700 900812" })).ok, "no listing");
  const caller = await prisma.enquiry.findFirstOrThrow({ where: { agencyId: by.agencyId, name: "New Caller" } });
  assert.ok((await saveApplicant(by, { ...none, phone: "07700 900899", enquiryId: caller.id })).ok, "the listing they enquired about");
});

test("only people who came in without a listing have none", async () => {
  const names = async (where: object) => (await prisma.applicant.findMany({ where: { agencyId: by.agencyId, ...where }, orderBy: { firstName: "asc" } })).map((a) => a.firstName);
  assert.deepEqual(await names({ NOT: onAListing }), ["Texted"]);
});
