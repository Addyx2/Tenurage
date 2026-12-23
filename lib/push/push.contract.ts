import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, mock, test } from "node:test";

import { prisma } from "@/lib/db";
import { setMarketing } from "@/lib/directory/marketing";
import { inboundToLinkbot } from "@/lib/linkbot/inbound";
import { CHANGES, READS, runChange } from "@/lib/office";
import { giveToTeam, receiveEnquiry } from "@/lib/reception/enquiries";
import { addDays, londonDay, londonTime } from "@/lib/time";

import { agencyLastInTouch, callStep, incomingCall, type Step } from "./call";
import { personByKey, personByPhone } from "./people";
import { callPerson, textPerson, textPhone } from "./push";

// Swarmp Push texting and calling people, against a real database and a
// stand-in for Twilio that records every text and call: a call waits for 1
// before the message, answers reach whoever asked or Reception, a missed call
// can be texted once, and STOP, the hours, odd numbers and the daily limit hold.

const texts: { to: string; body: string }[] = [];
/** What each text came from, and whether the network turns names down. */
const senders: string[] = [];
let noNames = false;
const calls: Record<string, string>[] = [];
let twilio: Server;
let agencyId = "";
let linkbotId = "";
let debo = { id: "", firstName: "Debo" };
let anna = { id: "", firstName: "Anna" };
let applicantId = "";
const NUMBER = "+447700900990";
const ANNA = "+447700900911";
const DEBO = "+447700900910";
const PRIYA = "+447700900912";
const OFFICE = "+441179000000";

const pending: Promise<unknown>[] = [];
const later = (work: () => Promise<unknown>) => void pending.push(work());
const settle = async () => { while (pending.length) await Promise.all(pending.splice(0)); };
const step = async (id: string, s: Step, fields: Record<string, string> = {}) => (await callStep(id, s, fields, later)).text();
const noon = () => londonTime(addDays(londonDay(), -1), "12:00")!;

async function ring(key: string, message = "The viewing moved to 3pm.", opts: { textIfMissed?: boolean } = {}) {
  const r = await callPerson(agencyId, (await personByKey(agencyId, key))!, message, debo, opts);
  assert.ok(r.ok, r.ok ? "" : r.reason);
  return r.callId;
}
const callRow = (id: string) => prisma.pushCall.findUniqueOrThrow({ where: { id } });

before(async () => {
  mock.timers.enable({ apis: ["Date"], now: noon() });
  twilio = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const form = Object.fromEntries(new URLSearchParams(raw));
      if (form.Body) {
        if (noNames && !form.From?.startsWith("+")) return void res.writeHead(400).end(JSON.stringify({ code: 21612, message: "Not allowed" }));
        texts.push({ to: form.To ?? "", body: form.Body });
        senders.push(form.From ?? "");
      }
      if (req.url?.endsWith("/Calls.json")) calls.push(form);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ sid: `X${texts.length + calls.length}`, incoming_phone_numbers: [] }));
    });
  });
  await new Promise<void>((done) => twilio.listen(0, done));
  process.env.TWILIO_API_URL = `http://localhost:${(twilio.address() as { port: number }).port}`;
  process.env.TWILIO_ACCOUNT_SID = `AC${"3".repeat(32)}`;
  process.env.TWILIO_AUTH_TOKEN = "test";
  process.env.APP_URL = "https://tenurage.test";
  delete process.env.TWILIO_FROM;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.RESEND_API_KEY;
  const stamp = Date.now();
  agencyId = (await prisma.agency.create({ data: { name: "Push & Sons", slug: `push-${stamp}`, phone: "0117 900 0000" } })).id;
  linkbotId = (await prisma.linkbot.create({ data: { agencyId, number: NUMBER, numberStatus: "active" } })).id;
  const member = (firstName: string, mobile: string) => prisma.user.create({ data: { agencyId, email: `${firstName}-${stamp}@push.test`, passwordHash: "x", firstName, lastName: "Smith", mobile } });
  debo = await member("Debo", DEBO);
  anna = await member("Anna", ANNA);
  applicantId = (await prisma.applicant.create({ data: { agencyId, firstName: "Priya", lastName: "Shah", phone: PRIYA, market: "LET", maxPrice: 1500 } })).id;
});

after(async () => {
  mock.timers.reset();
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
  twilio.close();
});

test("a text to a colleague says who it's from, and their first answer goes back to them", async () => {
  assert.ok((await textPerson(agencyId, (await personByKey(agencyId, `user:${anna.id}`))!, "Can you do the 3pm?", debo)).sent);
  assert.deepEqual(texts.at(-1), { to: ANNA, body: "Debo at Push & Sons: Can you do the 3pm?" });
  await inboundToLinkbot(linkbotId, ANNA, "Yes, no problem", "p1", later);
  await settle();
  assert.deepEqual(texts.slice(-2), [{ to: DEBO, body: 'Anna answered by text: "Yes, no problem"' }, { to: ANNA, body: "Passed on to Debo. Text again if you wanted Swarmp Push instead." }]);
  // The next one is for Swarmp Push, and Debo's reply isn't passed back round.
  const from = texts.length;
  await inboundToLinkbot(linkbotId, ANNA, "What's on today?", "p2", later);
  await inboundToLinkbot(linkbotId, DEBO, "Thanks", "p3", later);
  await settle();
  assert.equal(texts.slice(from).filter((t) => /answered by text/.test(t.body)).length, 0);
});

test("a call waits for 1, reads the message, and a colleague's spoken answer goes to whoever asked", async () => {
  const id = await ring(`user:${anna.id}`);
  assert.deepEqual([calls.at(-1)!.To, calls.at(-1)!.From, calls.at(-1)!.Url], [ANNA, NUMBER, `https://tenurage.test/api/webhooks/twilio/call/${id}/answer`]);
  const hello = await step(id, "answer");
  assert.match(hello, /automated call from Push &amp; Sons, with a message for Anna from Debo/);
  assert.doesNotMatch(hello, /3pm/, "voicemail, or whoever picked up, doesn't hear the message");
  assert.match(await step(id, "gate", { Digits: "1" }), /The viewing moved to 3pm\./);
  const from = texts.length;
  await step(id, "reply", { SpeechResult: "That's fine." });
  await step(id, "reply", { SpeechResult: "That's fine." });
  await settle();
  assert.deepEqual(texts.slice(from), [{ to: DEBO, body: 'Anna answered on the phone: "That\'s fine."' }]);
  await step(id, "status", { CallStatus: "completed", CallDuration: "61" });
  await step(id, "status", { CallStatus: "completed", CallDuration: "61" });
  // Two minutes on the line and the voice, once however often Twilio says it.
  assert.deepEqual(await prisma.creditUse.findMany({ where: { agencyId, kind: "calls" }, select: { amount: true, times: true } }), [{ amount: 177_600, times: 1 }]);
  const row = await callRow(id);
  assert.deepEqual([row.status, row.reply, !!row.endedAt], ["HEARD", "That's fine.", true]);
});

test("an applicant's answer lands in Reception once, and pressing 2 puts them through to the office", async () => {
  const id = await ring(`applicant:${applicantId}`);
  await step(id, "gate", { Digits: "1" });
  assert.match(await step(id, "reply", { Digits: "2" }), new RegExp(`<Dial[^>]*callerId="\\${NUMBER}"[^>]*><Number>\\${OFFICE}</Number>`));
  await step(id, "through", { DialCallStatus: "no-answer" });
  await step(id, "through", { DialCallStatus: "no-answer" });
  await settle();
  const got = await prisma.enquiry.findMany({ where: { agencyId, applicantId } });
  assert.deepEqual(got.map((e) => [e.source, e.name, e.status]), [["phone", "Priya Shah", "NEW"]]);
  await step(id, "status", { CallStatus: "completed" });
});

test("a missed call is texted once when asked for, and ringing back plays the message if it wasn't", async () => {
  const from = texts.length;
  const id = await ring(`applicant:${applicantId}`, "Your keys are ready.", { textIfMissed: true });
  await Promise.all([step(id, "status", { CallStatus: "no-answer" }), step(id, "status", { CallStatus: "no-answer" })]);
  await settle();
  assert.deepEqual(texts.slice(from), [{ to: PRIYA, body: "Your keys are ready.\nTo reply, text 07700 900990, or text it STOP to opt out." }]);
  assert.equal((await callRow(id)).status, "NO_ANSWER");
  // Already texted: ringing back goes to the office.
  assert.match(await (await incomingCall(agencyId, NUMBER, { From: PRIYA }, "/x")).text(), /Putting you through/);

  const next = await ring(`applicant:${applicantId}`, "Your keys are ready.");
  await step(next, "status", { CallStatus: "busy" });
  await settle();
  assert.equal(texts.length, from + 1);
  assert.match(await (await incomingCall(await agencyLastInTouch(PRIYA), NUMBER, { From: PRIYA }, "/x")).text(), new RegExp(`<Redirect[^>]*>[^<]*${next}/answer`));
  await step(next, "gate", { Digits: "1" });
  assert.equal((await callRow(next)).status, "HEARD");
});

test("someone else is signed for, told how to stop, and 9 on a call stops both", async () => {
  const phone = "+447700900913";
  assert.ok((await textPhone(agencyId, "07700 900913", "The boiler visit is at 9.", { name: "Gas Co", from: debo })).sent);
  assert.deepEqual([senders.at(-1), texts.at(-1)!.body], ["Push & Sons", "The boiler visit is at 9.\nTo reply, text 07700 900990, or text it STOP to opt out."]);
  const id = await ring("phone-447700900913");
  assert.match(await step(id, "answer"), /press 9/);
  await step(id, "gate", { Digits: "9" });
  const gasCo = (await personByPhone(agencyId, phone))!;
  assert.match((await textPerson(agencyId, gasCo, "Hello")).reason ?? "", /opted out/);
  const again = await callPerson(agencyId, gasCo, "Hello");
  assert.match(again.ok ? "" : again.reason, /not to be contacted/);
  await inboundToLinkbot(linkbotId, phone, "START", "p9", later);
  assert.ok((await textPerson(agencyId, gasCo, "Hello")).sent);
});

test("a text comes from the agency's name, but from the number when it's refused, needs an answer or is part of a conversation", async () => {
  const last = () => [senders.at(-1), texts.at(-1)!.body];
  const lee = (await personByPhone(agencyId, "+447700900915"))!;
  await textPerson(agencyId, lee, "Your keys are ready.", debo);
  assert.equal(senders.at(-1), "Push & Sons");
  await textPerson(agencyId, lee, "Reply if you still want them.", debo);
  assert.deepEqual(last(), [NUMBER, "Push & Sons: Reply if you still want them."]);
  noNames = true;
  await textPerson(agencyId, lee, "They're at the front desk.", debo);
  assert.deepEqual(last(), [NUMBER, "Push & Sons: They're at the front desk."]);
  noNames = false;
  await textPerson(agencyId, (await personByKey(agencyId, `user:${anna.id}`))!, "Hello", debo);
  assert.equal(senders.at(-1), NUMBER, "Teamline can always answer");

  // Once Reception has a number, whoever texts it is answered from it.
  const RECEPTION = "+447700900991";
  await prisma.linkbot.update({ where: { agencyId }, data: { receptionNumber: RECEPTION, receptionNumberStatus: "active" } });
  await inboundToLinkbot(linkbotId, lee.phone!, "What time do you close?", "r1", later, RECEPTION);
  await settle();
  await textPerson(agencyId, lee, "Six o'clock.", debo);
  assert.deepEqual(last(), [RECEPTION, "Push & Sons: Six o'clock."]);
  await prisma.linkbot.update({ where: { agencyId }, data: { receptionNumber: null, receptionNumberStatus: "none", textAs: "number" } });
  await textPerson(agencyId, (await personByPhone(agencyId, "+447700900916"))!, "Hello.", debo);
  assert.equal(senders.at(-1), NUMBER);
  await prisma.linkbot.update({ where: { agencyId }, data: { textAs: "name" } });
});

test("premium numbers and numbers abroad aren't rung, people outside Teamline aren't rung at night, and a day has a limit", async () => {
  const from = calls.length;
  for (const phone of ["0909 879 0000", "070 1234 5678", "+1 202 555 0100"]) assert.equal((await callPerson(agencyId, (await personByPhone(agencyId, phone))!, "Hi")).ok, false, phone);
  mock.timers.setTime(londonTime(londonDay(), "21:00")!.getTime());
  assert.equal((await callPerson(agencyId, (await personByKey(agencyId, applicantId))!, "Hi")).ok, false);
  assert.equal(calls.length, from);
  process.env.PUSH_PER_DAY = "1";
  const r = await callPerson(agencyId, (await personByKey(agencyId, `user-${anna.id}`))!, "Hi");
  assert.match(r.ok ? "" : r.reason, /limit/);
  delete process.env.PUSH_PER_DAY;
  mock.timers.setTime(noon().getTime());
});

test("Swarmp finds Teamline by name, shows the whole message for approval, and rings them once approved", async () => {
  const ctx = { agencyId, user: { id: debo.id, email: "debo@push.test", agencyId, firstName: "Debo", lastName: "Smith", role: "ADMIN" } };
  const found = (await READS.find!.run({ query: "Anna Smith" }, ctx)) as { teamline: { person: string }[] };
  assert.equal(found.teamline[0]?.person, `user:${anna.id}`);
  const input = { person: found.teamline[0]!.person, message: "Please bring the keys to 14 Cotham Grove.", marketing: false };
  assert.equal(await CHANGES.call_person!.describe(input, ctx), 'ring Anna Smith and say: "Please bring the keys to 14 Cotham Grove."');
  const from = calls.length;
  assert.match((await runChange("call_person", input, ctx)).message, /^Ringing Anna Smith/);
  assert.equal(calls.length, from + 1);
  assert.equal(await CHANGES.text_person!.describe({ person: "user:nobody", message: "Hi", marketing: false }, ctx), null);
});

test("Swarmp sends marketing only to someone who agreed to it, and never rings with it", async () => {
  const ctx = { agencyId, user: { id: debo.id, email: "debo@push.test", agencyId, firstName: "Debo", lastName: "Smith", role: "ADMIN" } };
  const input = { person: `applicant:${applicantId}`, message: "A new two bed in Clifton is just in.", marketing: true };
  const from = [texts.length, calls.length];
  assert.match(String(await CHANGES.text_person!.describe(input, ctx)), /marketing: "A new two bed/);
  assert.match((await runChange("text_person", input, ctx)).message, /hasn't agreed to marketing texts/);
  assert.match((await runChange("call_person", input, ctx)).message, /doesn't ring people with marketing/);
  assert.deepEqual([texts.length, calls.length], from);
  assert.ok((await runChange("text_person", { ...input, marketing: false, message: "Your viewing is at 3pm." }, ctx)).ok);
  assert.ok((await setMarketing(ctx.user, `applicant-${applicantId}`, "Website form")).ok);
  assert.ok((await runChange("text_person", input, ctx)).ok);
  assert.ok(!(await runChange("call_person", input, ctx)).ok);
  assert.equal(texts.length, from[0]! + 2);
});

test("an enquiry given to someone in Teamline is texted to them", async () => {
  const e = await receiveEnquiry(agencyId, { source: "phone", name: "Tom", phone: "07700 900914", message: "The boiler has stopped working" });
  assert.ok(await giveToTeam(agencyId, e.id, anna.id, debo.id));
  assert.deepEqual(texts.at(-1), { to: ANNA, body: `Enquiry for you from Tom: "The boiler has stopped working" It's in your Teamline inbox.` });
});
