import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";

import { prisma } from "@/lib/db";
import { inboundToLinkbot } from "@/lib/linkbot/inbound";
import { slotLabel } from "@/lib/linkbot/campaign";
import { calendarItems } from "@/lib/calendar";

import { pickUp, pickUpWaiting, runDue, startTalking, talk } from "./auto";
import { giveToTeam, receiveEnquiry, textReply } from "./enquiries";
import { freeTimes } from "./times";

// Swarmp answering enquiries by itself, against a real database with stand-ins
// for Twilio and Claude: it books only free times for the number it's texting,
// says so once, and leaves everything else to a person.

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
const say = (text: string): Block[] => [{ type: "text", text }];
const use = (name: string, input: unknown = {}): Block[] => [{ type: "tool_use", id: `t${Math.random()}`, name, input }];

const texts: { to: string; body: string }[] = [];
const asked: string[] = [];
/** What the stand-in Claude answers next, in order. */
let script: Block[][] = [];
let meanwhile: (() => Promise<unknown>) | null = null;
let twilioDown = false;
let server: Server;
let agencyId = "";
let linkbotId = "";
let userId = "";
let propertyId = "";
let sid = 0;
let numbers = 0;
const started: Promise<unknown>[] = [];

const later = (work: () => Promise<unknown>) => void started.push(work());
const settle = async () => {
  while (started.length) await started.shift();
};
const text = async (from: string, body: string) => {
  const r = await inboundToLinkbot(linkbotId, from, body, `a${++sid}`, later);
  await settle();
  return r;
};
const newPhone = () => `+4477009007${String(++numbers).padStart(2, "0")}`;
const latest = (phone: string) => prisma.enquiry.findFirstOrThrow({ where: { agencyId, phone }, orderBy: { createdAt: "desc" } });
const openSlot = (hours: number) => {
  const startAt = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + hours * 3_600_000);
  return prisma.viewing.create({ data: { agencyId, propertyId, startAt, endAt: new Date(startAt.getTime() + 20 * 60_000) } });
};
const ADDRESS = "14 Cotham Grove, Bristol";

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url?.includes("/v1/messages")) {
        asked.push(raw);
        const content = script.shift() ?? say("NONE");
        const work = meanwhile;
        meanwhile = null;
        await work?.();
        return res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: "stand-in", content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
      }
      if (twilioDown) return res.writeHead(400).end(JSON.stringify({ message: "Twilio said no" }));
      const form = new URLSearchParams(raw);
      if (form.get("Body")) texts.push({ to: form.get("To") ?? "", body: form.get("Body") ?? "" });
      res.end(JSON.stringify({ sid: `SMA${texts.length}`, incoming_phone_numbers: [] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { TWILIO_API_URL: url, TWILIO_ACCOUNT_SID: `AC${"0".repeat(32)}`, TWILIO_AUTH_TOKEN: "test", ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "test", PUSH_PER_DAY: "500" });
  agencyId = (await prisma.agency.create({ data: { name: "Auto Lettings", slug: `auto-${Date.now()}` } })).id;
  userId = (await prisma.user.create({ data: { agencyId, email: `auto-${Date.now()}@contract.test`, passwordHash: "x", firstName: "Off", lastName: "Ice" } })).id;
  linkbotId = (await prisma.linkbot.create({ data: { agencyId, number: "+447700900997", numberStatus: "active", reception: "auto" } })).id;
  propertyId = (await prisma.property.create({ data: { agencyId, market: "LET", address: ADDRESS, postcode: "BS6 6AL", kind: "flat", bedrooms: 2, price: 1450 } })).id;
});

beforeEach(() => {
  texts.length = 0;
  asked.length = 0;
  script = [];
  meanwhile = null;
  twilioDown = false;
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: agencyId } });
  await prisma.$disconnect();
  server.close();
});

test("a stranger asks to view: Swarmp answers, books the time they choose, and it's in the Calendar", async () => {
  const phone = newPhone();
  const slot = await openSlot(48);
  const time = slotLabel(slot.startAt);
  script = [use("find_property", { query: "Cotham" }), say(`Hi, it's Auto Lettings. We could show you round ${time}. What's your name?`)];
  await text(phone, "Can I view 14 Cotham Grove?");
  assert.equal(texts.length, 1);
  assert.match(asked[1]!, new RegExp(time));
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).nextAt], ["AI", null]);

  script = [use("book_viewing", { address: ADDRESS, time }), use("book_viewing", { address: ADDRESS, time, name: "Sam Okoro" }), say("NONE")];
  await text(phone, "Yes please, Sam Okoro");
  assert.match(asked[3]!, /first and last name/, "it can't book without a name");
  const e = await prisma.enquiry.findFirstOrThrow({ where: { agencyId, phone }, include: { applicant: true } });
  assert.deepEqual([e.status, e.outcome, e.applicant?.lastName, e.applicant?.phone], ["DONE", `Viewing at 14 Cotham Grove, ${time}`, "Okoro", phone]);
  assert.equal(texts.length, 2);
  assert.match(texts[1]!.body, new RegExp(`Auto Lettings: Your viewing at ${ADDRESS} is booked for ${time}`));
  const booked = await prisma.viewing.findUniqueOrThrow({ where: { id: slot.id } });
  assert.deepEqual([booked.status, booked.applicantId, booked.bookedVia], ["BOOKED", e.applicantId, "linkbot"]);
  const items = await calendarItems(agencyId, slot.startAt, new Date(slot.startAt.getTime() + 1));
  assert.ok(items.some((i) => i.key === `viewing-${slot.id}`));
});

test("saying it's booked when it isn't is never sent", async () => {
  const phone = newPhone();
  script = [say("Great, you're booked in for Saturday at 10!")];
  await text(phone, "Can I view 14 Cotham Grove on Saturday?");
  assert.deepEqual([(await latest(phone)).status, texts.length], ["TEAM", 1]);
  assert.match(texts[0]!.body, /passed this to someone/);
});

test("a tenant's repair is logged at the home on their tenancy, with a visit, and goes to Teamline to arrange", async () => {
  const phone = newPhone();
  await prisma.tenancy.create({ data: { agencyId, propertyId, tenants: "Dee Marsh", phone, rent: 1450, startOn: new Date("2026-01-01") } });
  const time = (await freeTimes(agencyId, propertyId))[3]!.label;
  const repair = { title: "Kitchen tap dripping", details: "Drips all night", urgent: false, time };
  script = [use("repair_times"), use("log_repair", { ...repair, time: "Sun 1 Jan 03:00" }), use("log_repair", repair), use("log_repair", repair), say("NONE")];
  await text(phone, "The kitchen tap is leaking");
  const repairs = await prisma.repair.findMany({ where: { agencyId, reporterPhone: phone }, include: { notes: true } });
  assert.equal(repairs.length, 1);
  assert.deepEqual([repairs[0]!.propertyId, repairs[0]!.visitAt && slotLabel(repairs[0]!.visitAt), repairs[0]!.notes[0]!.byName], [propertyId, time, "Swarmp"]);
  const e = await latest(phone);
  assert.deepEqual([e.status, e.outcomeHref], ["TEAM", `/maintenance/${repairs[0]!.id}`]);
  assert.match(e.pickReason, /Choose who's going/);
  const inbox = () => prisma.inboxItem.findFirst({ where: { agencyId, key: `enquiry:${e.id}`, doneAt: null } });
  assert.ok(await inbox(), "it's in the Teamline inbox");
  assert.equal(texts.length, 1, "told once, not again that it was passed on");
  assert.ok(!(await freeTimes(agencyId, propertyId)).some((t) => t.label === time));
  assert.equal(await startTalking(agencyId, e.id), true);
  assert.equal(await inbox(), null, "and leaves it when Swarmp takes it back");
});

test("someone who isn't a tenant can't log a repair at a home", async () => {
  const phone = newPhone();
  script = [use("log_repair", { title: "Broken door", details: "At 14 Cotham Grove", urgent: true }), use("hand_over", { reason: "Not on a tenancy." }), say("NONE")];
  await text(phone, "The front door at 14 Cotham Grove is broken");
  assert.equal(await prisma.repair.count({ where: { agencyId, reporterPhone: phone } }), 0);
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).pickReason], ["TEAM", "Not on a tenancy"]);
});

test("a valuation goes in the Calendar, and Teamline chooses who does it", async () => {
  const phone = newPhone();
  const time = (await freeTimes(agencyId))[2]!.label;
  script = [use("book_appointment", { type: "valuation", time, name: "Ana Reyes", address: "3 Elm Road, Bristol" }), say("NONE")];
  await text(phone, "I'd like a valuation");
  const event = await prisma.calendarEvent.findFirstOrThrow({ where: { agencyId, title: "Valuation: Ana Reyes" } });
  assert.equal(slotLabel(event.startAt), time);
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).outcomeHref], ["TEAM", `/calendar/${event.id}`]);
});

test("danger, offers and complaints never reach Swarmp, even half way through", async () => {
  const gas = newPhone();
  await text(gas, "I can smell gas in the kitchen");
  assert.deepEqual([(await latest(gas)).status, asked.length, texts.length], ["TEAM", 0, 0]);
  const phone = newPhone();
  script = [say("It's Auto Lettings. Yes, it's £1,450 a month. Would you like to see it?")];
  await text(phone, "Is 14 Cotham Grove still available?");
  await text(phone, "Actually there's a smell of gas here");
  assert.equal(asked.length, 1);
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).urgent], ["TEAM", true]);
  assert.match(texts[1]!.body, /0800 111 999/);
});

test("a text that lands while it's thinking gets one answer that covers both", async () => {
  const phone = newPhone();
  script = [say("First answer"), say("Second answer")];
  meanwhile = () => inboundToLinkbot(linkbotId, phone, "And is parking included?", `a${++sid}`, later);
  await text(phone, "Is 14 Cotham Grove still available?");
  assert.deepEqual(texts.map((t) => t.body.includes("Second answer")), [true]);
  assert.match(asked[1]!, /parking/);
});

test("when a person takes it over, or replies, Swarmp's answer is dropped and it can't book", async () => {
  const phone = newPhone();
  const slot = await openSlot(72);
  script = [use("book_viewing", { address: ADDRESS, time: slotLabel(slot.startAt), name: "Too Late" }), say("Here you go")];
  meanwhile = async () => giveToTeam(agencyId, (await latest(phone)).id, userId, userId);
  await text(phone, "Can I view 14 Cotham Grove?");
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).assigneeId, texts.length], ["TEAM", userId, 0]);
  assert.equal((await prisma.viewing.findUniqueOrThrow({ where: { id: slot.id } })).status, "OPEN");
  const other = newPhone();
  script = [say("Swarmp's answer")];
  meanwhile = async () => textReply(agencyId, (await latest(other)).id, "The office's answer");
  await text(other, "Can I view 14 Cotham Grove?");
  assert.deepEqual(texts.map((t) => t.body), ["The office's answer"]);
});

test("STOP ends it, and a text that doesn't go through goes to a person", async () => {
  const phone = newPhone();
  script = [say("It's Auto Lettings. Yes it is.")];
  await text(phone, "Is 14 Cotham Grove still available?");
  await text(phone, "STOP");
  assert.deepEqual([(await latest(phone)).status, texts.length], ["TEAM", 1]);
  const down = newPhone();
  twilioDown = true;
  script = [say("Yes it is.")];
  await text(down, "Is 14 Cotham Grove still available?");
  assert.match((await latest(down)).pickReason, /couldn't text them/);
});

test("a portal enquiry gets a text, their answer joins it, and an applicant's does too", async () => {
  const phone = newPhone();
  await prisma.applicant.create({ data: { agencyId, firstName: "Known", lastName: "Already", phone, market: "LET", maxPrice: 1500 } });
  const e = await receiveEnquiry(agencyId, { source: "rightmove", externalId: "rm-1", phone, message: "I'd like to view 14 Cotham Grove" });
  script = [say("It's Auto Lettings about your enquiry. When suits you?")];
  assert.equal(await startTalking(agencyId, e.id), true);
  await talk(e.id);
  script = [say("How about next week?")];
  await text(phone, "Any time after five");
  assert.equal(texts.length, 2);
  assert.match(asked[1]!, /I'd like to view 14 Cotham Grove/);
  assert.equal(await prisma.enquiry.count({ where: { agencyId, phone } }), 1);
});

test("a turn that was cut off is taken again, and someone who goes quiet is passed to Teamline without another text", async () => {
  const phone = newPhone();
  const e = await receiveEnquiry(agencyId, { source: "text", phone, message: "Is 14 Cotham Grove still available?" });
  await prisma.smsMessage.create({ data: { agencyId, phone, direction: "IN", body: e.message, status: "RECEIVED" } });
  await startTalking(agencyId, e.id, new Date(Date.now() + 60_000));
  await talk(e.id);
  assert.equal(texts.length, 0, "not due yet");
  await prisma.enquiry.update({ where: { id: e.id }, data: { nextAt: new Date(Date.now() - 1000) } });
  script = [say("Yes it is.")];
  await runDue();
  assert.equal(texts.length, 1);
  await runDue(new Date(Date.now() + 25 * 3_600_000));
  assert.deepEqual([(await latest(phone)).status, texts.length], ["TEAM", 1]);
  assert.match((await latest(phone)).pickReason, /gone quiet/);
});

test("two auto-replies can't text each other for ever", async () => {
  const phone = newPhone();
  for (let i = 0; i < 12; i++) {
    script = [say(`Answer ${i}`)];
    await text(phone, "Is it still available?");
    if ((await latest(phone)).status === "TEAM") break;
  }
  assert.equal((await latest(phone)).status, "TEAM");
  assert.ok(texts.length <= 11);
});

test("switching Auto-Swarmp on takes the week's waiting enquiries, and leaves older ones", async () => {
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { reception: "approve" } });
  const [asks, complains, old] = [newPhone(), newPhone(), newPhone()];
  for (const p of [asks, old]) await text(p, "Is 14 Cotham Grove still available?");
  await text(complains, "I want to make a complaint");
  await prisma.enquiry.updateMany({ where: { agencyId, phone: old }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { reception: "auto" } });
  script = [say("It's Auto Lettings. Yes it is.")];
  await pickUpWaiting(agencyId, later);
  await settle();
  assert.deepEqual(await Promise.all([asks, complains, old].map(async (p) => (await latest(p)).status)), ["AI", "TEAM", "NEW"]);
  // Answered now in the daytime, or at 8am.
  assert.equal(texts.length, (await latest(asks)).nextAt ? 0 : 1);
});

test("an agency that checks replies first is left to triage, and one with no way to text gets a draft for Teamline", async () => {
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { reception: "approve" } });
  const phone = newPhone();
  await text(phone, "Is 14 Cotham Grove still available?");
  assert.deepEqual([(await latest(phone)).status, asked.length], ["NEW", 0]);
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { reception: "auto" } });
  const e = await receiveEnquiry(agencyId, { source: "email", email: "e@example.com", message: "Is 14 Cotham Grove still available?" });
  script = [say("It's Auto Lettings: yes, it is.")];
  await pickUp(agencyId, e.id, later);
  await settle();
  const now = await prisma.enquiry.findUniqueOrThrow({ where: { id: e.id } });
  assert.deepEqual([now.status, now.draftStatus, texts.length], ["TEAM", "READY", 0]);
});
