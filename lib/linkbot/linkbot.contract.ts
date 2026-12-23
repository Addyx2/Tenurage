import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, mock, test } from "node:test";

import { prisma } from "@/lib/db";
import { addDays, londonDay, londonTime } from "@/lib/time";
import { bookSlot, cancelBooking, moveBooking } from "@/lib/viewings";

import { candidates, startCampaign, tick } from "./campaign";
import { inboundToLinkbot, inboundToShared } from "./inbound";

// Swarmp Push end to end against a real database, with a stand-in for Twilio
// that records every text: invitations go out in waves to matched
// applicants, a NO is recorded, the next wave goes when due, the first YES
// gets a slot, everyone still holding an invitation hears when it's full,
// STOP is honoured, and an office text "YES 1234" runs a held job once.

const texts: { to: string; body: string }[] = [];
let twilio: Server;
let agencyId = "";
let linkbotId = "";
let officeUserId = "";
const OFFICE_MOBILE = "+447700900900";
const phones = ["+447700900501", "+447700900502", "+447700900503", "+447700900504"];

// Work that would run after the response, run straight away and awaited.
const pending: Promise<unknown>[] = [];
const later = (work: () => Promise<unknown>) => void pending.push(work());
const settle = async () => { await Promise.all(pending.splice(0)); };

before(async () => {
  // Swarmp Push starts conversations by day only, so these tests always run at noon yesterday (before any time the database stamps).
  mock.timers.enable({ apis: ["Date"], now: londonTime(addDays(londonDay(), -1), "12:00")! });
  twilio = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const form = new URLSearchParams(raw);
      if (form.get("Body")) texts.push({ to: form.get("To") ?? "", body: form.get("Body") ?? "" });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ sid: `SM${texts.length}`, incoming_phone_numbers: [] }));
    });
  });
  await new Promise<void>((done) => twilio.listen(0, done));
  process.env.TWILIO_API_URL = `http://localhost:${(twilio.address() as { port: number }).port}`;
  process.env.TWILIO_ACCOUNT_SID = `AC${"0".repeat(32)}`;
  process.env.TWILIO_AUTH_TOKEN = "test";
  process.env.TWILIO_FROM = "+447700900000";
  delete process.env.ANTHROPIC_API_KEY;

  const agency = await prisma.agency.create({ data: { name: "Contract Lettings", slug: `contract-${Date.now()}` } });
  agencyId = agency.id;
  officeUserId = (await prisma.user.create({ data: { agencyId, email: `office-${Date.now()}@contract.test`, passwordHash: "x", firstName: "Off", lastName: "Ice", role: "ADMIN", mobile: OFFICE_MOBILE } })).id;
  // Already has a number, so no purchase is attempted.
  linkbotId = (await prisma.linkbot.create({ data: { agencyId, number: "+447700900999", numberStatus: "active" } })).id;
  for (const [i, phone] of phones.entries()) {
    await prisma.applicant.create({ data: { agencyId, firstName: `App${i}`, lastName: "Licant", phone, market: "LET", minBedrooms: 2, maxPrice: 1500 + i * 100, areas: ["BS6"], marketingAt: new Date(), marketingHow: "Website form" } });
  }
  // Doesn't match (wants a sale): never invited.
  await prisma.applicant.create({ data: { agencyId, firstName: "Buyer", lastName: "Only", phone: "+447700900599", market: "SALE", maxPrice: 300000, areas: ["BS6"] } });
});

after(async () => {
  mock.timers.reset();
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
  twilio.close();
});

let day = 1;
async function property(slots: number) {
  const p = await prisma.property.create({ data: { agencyId, market: "LET", address: `${day} Test Road, Bristol`, postcode: "BS6 5AA", kind: "flat", bedrooms: 2, price: 1400 } });
  for (let i = 0; i < slots; i++) {
    const startAt = new Date(Date.now() + day * 86_400_000 + i * 20 * 60_000);
    await prisma.viewing.create({ data: { agencyId, propertyId: p.id, startAt, endAt: new Date(startAt.getTime() + 15 * 60_000) } });
  }
  day++;
  return p;
}
const invites = (from = 0) => texts.slice(from).filter((t) => /Reply YES \d{4}/.test(t.body));
const codeFor = (phone: string) => texts.filter((t) => t.to === phone).at(-1)!.body.match(/YES (\d{4})/)![1];

test("waves: NO is recorded, the next wave goes when due, the first YES wins, the rest are told it's full", async () => {
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { waveSize: 2 } });
  const p = await property(1);
  const started = await startCampaign(agencyId, p.id, null);
  assert.ok(started.ok);
  assert.equal(started.invited, 2);
  const wave1 = invites().map((t) => t.to);
  assert.equal(wave1.length, 2);
  assert.ok(!wave1.includes("+447700900599"), "a buyer isn't invited to a let");

  assert.match((await inboundToLinkbot(linkbotId, wave1[0], `no ${codeFor(wave1[0])}`, "in1", later))!, /won't book/);

  await tick();
  assert.equal(invites().length, 2, "the next wave waits until it's due");
  await prisma.viewingCampaign.update({ where: { id: started.ok ? started.campaignId : "" }, data: { nextWaveAt: new Date(Date.now() - 1000) } });
  await tick();
  const all = invites().map((t) => t.to);
  assert.equal(all.length, 4);
  assert.equal(new Set(all).size, 4, "nobody is invited twice");

  const taker = all[3];
  assert.match((await inboundToLinkbot(linkbotId, taker, `YES ${codeFor(taker)}`, "in2", later))!, /^Booked:/);
  const booked = await prisma.viewing.findFirstOrThrow({ where: { propertyId: p.id } });
  assert.equal(booked.status, "BOOKED");
  assert.equal(booked.bookedVia, "linkbot");

  const told = texts.filter((t) => /now full/.test(t.body)).map((t) => t.to).sort();
  assert.deepEqual(told, [wave1[1], all[2]].sort(), "those still holding an invitation are told; the one who said no isn't");
  const late = all[2];
  const lateCode = texts.filter((t) => t.to === late && /Reply YES/.test(t.body)).at(-1)!.body.match(/YES (\d{4})/)![1];
  assert.match((await inboundToLinkbot(linkbotId, late, `YES ${lateCode}`, "in3", later))!, /has closed/);
  const campaign = await prisma.viewingCampaign.findFirstOrThrow({ where: { propertyId: p.id } });
  assert.equal(campaign.outcome, "filled");
});

test("STOP on the shared number opts the applicant out; they aren't invited; START turns texts back on", async () => {
  const phone = phones[0];
  assert.match((await inboundToShared(phone, "STOP", "in4", later))!, /won't get any more texts/);
  const before = texts.length;
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { waveSize: 10 } });
  const p = await property(2);
  const started = await startCampaign(agencyId, p.id, null);
  assert.ok(started.ok);
  assert.equal(invites(before).filter((t) => t.to === phone).length, 0);
  assert.equal(started.invited, 3);
  assert.match((await inboundToShared(phone, "start", "in5", later))!, /back on/);
  assert.equal((await prisma.applicant.findFirstOrThrow({ where: { agencyId, phone } })).smsOptOutAt, null);
});

test("someone who hasn't agreed to marketing texts is invited only to a home they asked about", async () => {
  await prisma.applicant.updateMany({ where: { agencyId }, data: { marketingAt: null } });
  const p = await property(1);
  const before = texts.length;
  const refused = await startCampaign(agencyId, p.id, null);
  assert.match(refused.ok ? "" : refused.error, /The 4 people who match haven't agreed to marketing texts/);
  assert.equal(texts.length, before);
  assert.equal(await prisma.viewingCampaign.count({ where: { propertyId: p.id } }), 0);

  // One asked about this home, one only reported a repair there, and one agreed as a contact.
  const [asked, repair, contact] = await prisma.applicant.findMany({ where: { agencyId, market: "LET" }, orderBy: { phone: "asc" } });
  await prisma.enquiry.create({ data: { agencyId, applicantId: asked!.id, propertyId: p.id, source: "text", kind: "viewing", message: "Can I see it?" } });
  await prisma.enquiry.create({ data: { agencyId, applicantId: repair!.id, propertyId: p.id, source: "text", kind: "repair", message: "The tap drips" } });
  await prisma.contact.create({ data: { agencyId, name: `${contact!.firstName} ${contact!.lastName}`, phone: contact!.phone, marketingAt: new Date(), marketingHow: "Website form" } });
  assert.deepEqual((await candidates(agencyId, p.id)).ranked.map((c) => c.id).sort(), [asked!.id, contact!.id].sort());
  const started = await startCampaign(agencyId, p.id, null);
  assert.ok(started.ok && started.invited === 2);
  assert.deepEqual(invites(before).map((t) => t.to).sort(), [asked!.phone, contact!.phone].sort());
});

test("an office job held for a code runs once on YES, and a NO cancels another", async () => {
  const p = await property(1);
  const job = await prisma.linkbotAction.create({ data: { agencyId, userId: officeUserId, code: "4321", tool: "set_property_status", input: { propertyId: p.id, status: "UNDER_OFFER" }, summary: "mark it under offer", expiresAt: new Date(Date.now() + 600_000) } });
  assert.equal(await inboundToLinkbot(linkbotId, OFFICE_MOBILE, "YES 4321", "in6", later), null, "office replies are texted, not returned");
  await settle();
  assert.equal((await prisma.property.findUniqueOrThrow({ where: { id: p.id } })).status, "UNDER_OFFER");
  assert.equal((await prisma.linkbotAction.findUniqueOrThrow({ where: { id: job.id } })).status, "done");

  await inboundToLinkbot(linkbotId, OFFICE_MOBILE, "YES 4321", "in7", later);
  await settle();
  assert.match(texts.filter((t) => t.to === OFFICE_MOBILE).at(-1)!.body, /No job is waiting/);

  await prisma.linkbotAction.create({ data: { agencyId, userId: officeUserId, code: "5555", tool: "set_property_status", input: { propertyId: p.id, status: "WITHDRAWN" }, summary: "withdraw it", expiresAt: new Date(Date.now() + 600_000) } });
  await inboundToLinkbot(linkbotId, OFFICE_MOBILE, "no 5555", "in8", later);
  await settle();
  assert.equal((await prisma.property.findUniqueOrThrow({ where: { id: p.id } })).status, "UNDER_OFFER");
});

test("texts from unknown numbers get no reply", async () => {
  assert.equal(await inboundToLinkbot(linkbotId, "+447700900777", "hello", "in9", later), null);
  assert.equal(await inboundToShared("+447700900778", "YES 1111", "in10", later), null);
});

const at = (time: string, days = 0) => londonTime(addDays(londonDay(), days), time)!;

test("a bare YES books when there's one open invitation, and a text Twilio sends twice is dealt with once", async () => {
  await prisma.viewingCampaign.updateMany({ where: { agencyId }, data: { status: "DONE" } });
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { waveSize: 1 } });
  const p = await property(2);
  const from = texts.length;
  assert.ok((await startCampaign(agencyId, p.id, null)).ok);
  const to = invites(from)[0]!.to;
  assert.match((await inboundToLinkbot(linkbotId, to, "Yes", "in11", later))!, /^Booked:/);
  assert.equal(await inboundToLinkbot(linkbotId, to, "Yes", "in11", later), null);
  assert.equal(await prisma.viewing.count({ where: { propertyId: p.id, status: "BOOKED" } }), 1);
});

test("at night a campaign waits for the morning, and one whose property is let texts nobody else", async () => {
  await prisma.viewingCampaign.updateMany({ where: { agencyId }, data: { status: "DONE" } });
  const p = await property(2);
  const from = texts.length;
  const r = await startCampaign(agencyId, p.id, null, at("22:30"));
  assert.ok(r.ok);
  assert.equal(r.startsAt?.getTime(), at("08:00", 1).getTime());
  await tick(at("23:30"));
  assert.equal(texts.length, from, "nobody is texted at night");
  await prisma.property.update({ where: { id: p.id }, data: { status: "LET_AGREED" } });
  await tick(at("08:01", 1));
  assert.equal(invites(from).filter((t) => t.body.includes(p.address)).length, 0);
  assert.equal((await prisma.viewingCampaign.findFirstOrThrow({ where: { propertyId: p.id } })).status, "STOPPED");
});

test("when texting isn't available, filling says so and invites nobody", async () => {
  const p = await property(1);
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { enabled: false } });
  const r = await startCampaign(agencyId, p.id, null);
  assert.equal(r.ok, false);
  assert.equal(await prisma.viewingCampaign.count({ where: { propertyId: p.id } }), 0);
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { enabled: true } });
});

test("without AI, an applicant's message reaches the office and they're told so once", async () => {
  const phone = phones[1]!;
  const from = texts.length;
  await inboundToLinkbot(linkbotId, phone, "I'd like to offer £1,350", "in12", later);
  await settle();
  await inboundToLinkbot(linkbotId, phone, "Are you there?", "in13", later);
  await settle();
  const messages = await prisma.enquiry.findMany({ where: { agencyId, source: "linkbot" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(messages.map((m) => [m.message, m.kind, m.status]), [["I'd like to offer £1,350", "offer", "NEW"], ["Are you there?", "other", "NEW"]]);
  assert.equal(texts.slice(from).filter((t) => /passed your message/.test(t.body)).length, 1);
});

test("the office books, moves and cancels; one slot never goes to two people, and a cancelled time opens again", async () => {
  const p = await property(2);
  const [one, two] = await prisma.viewing.findMany({ where: { propertyId: p.id }, orderBy: { startAt: "asc" } });
  const [ann, bob] = await prisma.applicant.findMany({ where: { agencyId, market: "LET" }, take: 2 });
  const race = await Promise.all([bookSlot(agencyId, one!.id, ann!.id), bookSlot(agencyId, one!.id, bob!.id)]);
  assert.equal(race.filter((r) => r.ok).length, 1);
  const moved = await moveBooking(agencyId, one!.id, two!.id);
  assert.ok(moved.ok);
  const open = await prisma.viewing.findMany({ where: { propertyId: p.id, status: "OPEN" } });
  assert.deepEqual(open.map((v) => v.startAt.getTime()), [one!.startAt.getTime()], "the time they left is free again");
  assert.equal(await cancelBooking(agencyId, two!.id), true);
  assert.equal(await cancelBooking(agencyId, two!.id), false);
  assert.equal(await prisma.viewing.count({ where: { propertyId: p.id, status: "OPEN" } }), 2);
  assert.equal((await bookSlot("another-agency", open[0]!.id, ann!.id)).ok, false);
});
