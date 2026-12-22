import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { inboundToLinkbot, inboundToShared } from "@/lib/linkbot/inbound";

import { claimForDraft, PUBLIC_TOOLS, writeDraft } from "./draft";
import { giveToTeam, pickOf, receiveEnquiry, textReply } from "./enquiries";

// Reception end to end against a real database, with stand-ins for Twilio and
// Claude: strangers' texts land once, triage picks, the assistant only drafts,
// a reply goes once, STOP is honoured, and agencies never see each other's.

const texts: { to: string; body: string }[] = [];
let twilioDown = false;
let asked = "";
let whileDrafting: (() => Promise<unknown>) | null = null;
let server: Server;
let agencyId = "";
let otherAgencyId = "";
let linkbotId = "";
let userId = "";

const later = (work: () => Promise<unknown>) => void work();
const text = (from: string, body: string, sid: string) => inboundToLinkbot(linkbotId, from, body, sid, later);
const latest = (phone: string) => prisma.enquiry.findFirstOrThrow({ where: { agencyId, phone }, orderBy: { createdAt: "desc" } });

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url?.includes("/v1/messages")) {
        asked = raw;
        await whileDrafting?.();
        return res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: "stand-in", content: [{ type: "text", text: "It's Reception Lettings: yes, it's available." }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
      }
      if (twilioDown) return res.writeHead(400).end(JSON.stringify({ message: "Twilio said no" }));
      const form = new URLSearchParams(raw);
      if (form.get("Body")) texts.push({ to: form.get("To") ?? "", body: form.get("Body") ?? "" });
      res.end(JSON.stringify({ sid: `SM${texts.length}`, incoming_phone_numbers: [] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { TWILIO_API_URL: url, TWILIO_ACCOUNT_SID: `AC${"0".repeat(32)}`, TWILIO_AUTH_TOKEN: "test", TWILIO_FROM: "+447700900000", ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "test" });
  agencyId = (await prisma.agency.create({ data: { name: "Reception Lettings", slug: `reception-${Date.now()}` } })).id;
  otherAgencyId = (await prisma.agency.create({ data: { name: "Other Lettings", slug: `reception-other-${Date.now()}` } })).id;
  userId = (await prisma.user.create({ data: { agencyId, email: `reception-${Date.now()}@contract.test`, passwordHash: "x", firstName: "Off", lastName: "Ice" } })).id;
  linkbotId = (await prisma.linkbot.create({ data: { agencyId, number: "+447700900998", numberStatus: "active", reception: "approve" } })).id;
  await prisma.property.create({ data: { agencyId, market: "LET", address: "14 Cotham Grove, Bristol", postcode: "BS6 6AL", kind: "flat", bedrooms: 2, price: 1450 } });
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, otherAgencyId] } } });
  await prisma.$disconnect();
  server.close();
});

test("a stranger's text lands once, triaged, with no automatic reply; their next text joins it", async () => {
  const phone = "+447700900601";
  assert.equal(await text(phone, "Is 14 Cotham Grove still available?", "r1"), null);
  await text(phone, "Is 14 Cotham Grove still available?", "r1");
  await text(phone, "Actually there's a smell of gas", "r2");
  const all = await prisma.enquiry.findMany({ where: { agencyId, phone }, include: { property: true } });
  assert.equal(all.length, 1);
  assert.equal(all[0]!.message, "Is 14 Cotham Grove still available?\nActually there's a smell of gas");
  assert.equal(all[0]!.property?.address, "14 Cotham Grove, Bristol");
  assert.deepEqual([all[0]!.urgent, all[0]!.pick], [true, "TEAM"]);
  assert.equal(texts.length, 0);
});

test("two texts landing together are both kept", async () => {
  const phone = "+447700900602";
  await text(phone, "Hello", "r3");
  await Promise.all([text(phone, "one", "r4"), text(phone, "two", "r5"), text(phone, "three", "r6")]);
  assert.deepEqual((await latest(phone)).message.split("\n").sort(), ["Hello", "one", "three", "two"]);
});

test("the assistant drafts and sends nothing; the office's reply goes once and closes it", async () => {
  const phone = "+447700900603";
  await text(phone, "Can I view 14 Cotham Grove?", "r7");
  const e = await latest(phone);
  assert.equal(pickOf(e).pick, "AI");
  assert.equal(await claimForDraft(agencyId, e.id), true);
  assert.equal(await claimForDraft(agencyId, e.id), false, "already being drafted");
  await writeDraft(agencyId, e.id);
  const drafted = await latest(phone);
  assert.deepEqual([drafted.status, drafted.draftStatus, drafted.draft], ["AI", "READY", "It's Reception Lettings: yes, it's available."]);
  assert.match(asked, /Can I view 14 Cotham Grove/);
  assert.equal(texts.length, 0);
  const sent = await Promise.all([textReply(agencyId, e.id, "Yes, Saturday?"), textReply(agencyId, e.id, "Yes, Saturday?")]);
  assert.equal(sent.filter((r) => r.sent).length, 1);
  assert.deepEqual(texts.map((t) => [t.to, t.body]), [[phone, "Yes, Saturday?"]]);
  assert.equal((await latest(phone)).status, "DONE");
});

test("a draft is dropped if they text again, or Teamline takes it, while it's being written", async () => {
  const phone = "+447700900604";
  await text(phone, "Is parking included?", "r8");
  const e = await latest(phone);
  await claimForDraft(agencyId, e.id);
  whileDrafting = () => text(phone, "And I want to complain", "r9");
  await writeDraft(agencyId, e.id);
  assert.deepEqual([(await latest(phone)).status, (await latest(phone)).draft, (await latest(phone)).pick], ["NEW", null, "TEAM"]);
  await claimForDraft(agencyId, e.id);
  whileDrafting = () => giveToTeam(agencyId, e.id, userId, userId);
  await writeDraft(agencyId, e.id);
  whileDrafting = null;
  const now = await latest(phone);
  assert.deepEqual([now.status, now.assigneeId, now.draft, now.draftStatus], ["TEAM", userId, null, null]);
});

test("a reply that doesn't go through leaves the enquiry open", async () => {
  const e = await receiveEnquiry(agencyId, { source: "phone", phone: "07700 900605", message: "Any 2 beds?" });
  twilioDown = true;
  assert.equal((await textReply(agencyId, e.id, "Yes")).sent, false);
  twilioDown = false;
  const now = await prisma.enquiry.findUniqueOrThrow({ where: { id: e.id } });
  assert.deepEqual([now.status, now.repliedAt], ["NEW", null]);
});

test("someone who isn't an applicant and texts STOP isn't texted, until START", async () => {
  const phone = "+447700900606";
  await text(phone, "Any flats?", "r10");
  const e = await latest(phone);
  await text(phone, "STOP", "r11");
  assert.match((await textReply(agencyId, e.id, "Yes")).reason ?? "", /STOP/);
  assert.equal((await latest(phone)).message, "Any flats?", "STOP isn't an enquiry");
  await text(phone, "START", "r12");
  assert.equal((await textReply(agencyId, e.id, "Yes")).sent, true);
  // The shared number too, once the agency has texted them.
  await inboundToShared(phone, "stop", "r13", later);
  const next = await receiveEnquiry(agencyId, { source: "phone", phone, message: "Any houses?" });
  assert.match((await textReply(agencyId, next.id, "Yes")).reason ?? "", /STOP/);
});

test("a portal's enquiry delivered twice is kept once, per agency", async () => {
  const lead = { source: "zoopla" as const, externalId: "z-1", name: "Zed", email: "z@example.com", message: "Interested in 14 Cotham Grove" };
  const [a, b] = await Promise.all([receiveEnquiry(agencyId, lead), receiveEnquiry(agencyId, lead)]);
  assert.equal(a.id, b.id);
  assert.notEqual((await receiveEnquiry(otherAgencyId, lead)).id, a.id);
});

test("one agency can't move, draft or answer another's, or give one to someone else's staff", async () => {
  const e = await receiveEnquiry(otherAgencyId, { source: "phone", phone: "07700 900607", message: "Hello" });
  assert.equal(await giveToTeam(agencyId, e.id, null, userId), false);
  assert.equal(await claimForDraft(agencyId, e.id), false);
  assert.equal((await textReply(agencyId, e.id, "Hi")).sent, false);
  assert.equal(await giveToTeam(otherAgencyId, e.id, userId, userId), false);
});

test("the assistant's look-ups for strangers show properties, never people", async () => {
  const a = await prisma.applicant.create({ data: { agencyId, firstName: "Private", lastName: "Person", market: "LET", maxPrice: 2000 } });
  const p = await prisma.property.findFirstOrThrow({ where: { agencyId } });
  const startAt = new Date(Date.now() + 86_400_000);
  await prisma.viewing.create({ data: { agencyId, propertyId: p.id, applicantId: a.id, status: "BOOKED", startAt, endAt: startAt } });
  const seen = JSON.stringify([await PUBLIC_TOOLS.find_property!.run({ query: "Cotham" }, { agencyId }), await PUBLIC_TOOLS.available_properties!.run({ market: "LET" }, { agencyId })]);
  assert.match(seen, /14 Cotham Grove/);
  assert.doesNotMatch(seen, /Private|Person/);
});
