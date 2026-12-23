import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { after, afterEach, before, mock, test } from "node:test";

import { prisma } from "@/lib/db";
import { slotLabel } from "@/lib/linkbot/campaign";
import { callStep, incomingCall } from "@/lib/push/call";
import { addDays, londonDay, londonTime } from "@/lib/time";

import { validWebhook, webhookSignature } from "./openai";
import { incoming, takeOver } from "./session";
import { liveStep, type LiveStep } from "./steps";

// Swarmp on the phone, against a real database and stand-ins for Twilio, for
// OpenAI's voice (its webhook, its REST calls and its socket) and for the AI
// that thinks: a call is answered once, booked, passed on, put through and
// handed between servers, and falls back to the office when OpenAI isn't there.

type Sent = { type: string; content?: string; delegation_id?: string | null };
type Step = { text: string } | { tool: string; input: unknown };

let server: Server;
let agencyId = "";
let linkbotId = "";
const NUMBER = "+447700900880";
const OFFICE = "+441179000001";
const PRIYA = "+447700900881";
const TENANT = "+447700900882";

const texts: { to: string; body: string }[] = [];
const rest: string[] = [];
let accepted: Record<string, never>[] = [];
let sockets: { session: string; socket: Socket; sent: Sent[]; open: boolean }[] = [];
let thinking: Step[] = [];
let prompts: string[] = [];
let down = false;
const summary = { summary: "They rang about a flat." };
let sums: { summary: string; name?: string; needsPerson?: string } = { ...summary };

const pending: Promise<unknown>[] = [];
const later = (work: () => Promise<unknown>) => void pending.push(work());
const settle = async () => { while (pending.length) await Promise.all(pending.splice(0)); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, look: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (let i = 0; i < 160; i++) {
    const got = await look();
    if (got) return got as NonNullable<T>;
    await wait(25);
  }
  throw new Error(`Waited too long for ${what}`);
}

/** A frame from the server, which isn't masked. */
function frame(text: string): Buffer {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
}

/** The text frames a client has sent, which are masked. */
function reader(on: (text: string) => void, bye: () => void) {
  let buffer = Buffer.alloc(0);
  return (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 6) {
      let size = buffer[1]! & 127;
      let at = 2;
      if (size === 126) { size = buffer.readUInt16BE(2); at = 4; }
      if (buffer.length < at + 4 + size) return;
      const mask = buffer.subarray(at, at + 4);
      const body = Buffer.from(buffer.subarray(at + 4, at + 4 + size).map((b, i) => b ^ mask[i % 4]!));
      if ((buffer[0]! & 15) === 1) on(body.toString());
      if ((buffer[0]! & 15) === 8) bye();
      buffer = buffer.subarray(at + 4 + size);
    }
  };
}

function think(body: { input: { content?: unknown }[]; tools: { name: string }[] }): Step {
  if (body.tools.some((t) => t.name === "keep")) return JSON.stringify(body.input).includes("function_call_output") ? { text: "Kept." } : { tool: "keep", input: sums };
  prompts.push(JSON.stringify(body.input));
  return thinking.shift() ?? { text: "I've checked that for you." };
}

before(async () => {
  mock.timers.enable({ apis: ["Date"], now: londonTime(addDays(londonDay(), -1), "12:00")! });
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const url = req.url!;
      if (url.startsWith("/api/live/")) {
        const work = await takeOver(url.split("/")[3]!, JSON.parse(raw).relay, Date.now());
        if (work) pending.push(work());
        return void res.writeHead(work ? 204 : 404).end();
      }
      if (url.endsWith("/responses")) {
        const step = think(JSON.parse(raw));
        const output = "tool" in step ? [{ type: "function_call", call_id: `c${Math.random()}`, name: step.tool, arguments: JSON.stringify(step.input) }] : [{ type: "message", role: "assistant", content: [{ type: "output_text", text: step.text }] }];
        res.setHeader("Content-Type", "text/event-stream");
        return void res.end(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`);
      }
      const live = /\/live\/sessions\/([^/]+)\/(\w+)$/.exec(url);
      if (live) {
        rest.push(`${live[2]} ${live[1]}`);
        if (live[2] === "accept") accepted.push(JSON.parse(raw));
        if (live[2] === "hangup") say(live[1]!, { type: "session.closed", reason: "close_requested" });
        return void res.writeHead(down ? 500 : 200).end();
      }
      const form = Object.fromEntries(new URLSearchParams(raw));
      if (form.Body) texts.push({ to: form.To ?? "", body: form.Body });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ sid: `X${texts.length}`, incoming_phone_numbers: [] }));
    });
  });
  server.on("upgrade", (req, socket: Socket) => {
    assert.equal(req.headers.authorization, "Bearer test-key");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64")}\r\n\r\n`);
    const line = { session: req.url!.split("/").at(-2)!, socket, sent: [] as Sent[], open: true };
    socket.on("data", reader((t) => line.sent.push(JSON.parse(t)), () => { line.open = false; socket.end(Buffer.from([0x88, 0])); }));
    socket.on("close", () => (line.open = false));
    socket.on("end", () => (line.open = false));
    socket.on("error", () => undefined);
    sockets.push(line);
  });
  await new Promise<void>((done) => server.listen(0, done));
  const here = `http://localhost:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    TWILIO_API_URL: here, TWILIO_ACCOUNT_SID: `AC${"3".repeat(32)}`, TWILIO_AUTH_TOKEN: "test", APP_URL: here,
    OPENAI_BASE_URL: `${here}/v1`, OPENAI_API_KEY: "test-key", OPENAI_PROJECT_ID: "proj_test", OPENAI_WEBHOOK_SECRET: `whsec_${Buffer.from("secret").toString("base64")}`,
    LIVE_GOODBYE_MS: "20", LIVE_SETTLE_MS: "20",
  });
  for (const k of ["TWILIO_FROM", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "AI_COMPATIBLE_URL", "AI_MODEL", "RESEND_API_KEY"]) delete process.env[k];
  const stamp = crypto.randomUUID();
  agencyId = (await prisma.agency.create({ data: { name: "Live & Let", slug: `live-${stamp}`, plan: "ultra", phone: "0117 900 0001" } })).id;
  linkbotId = (await prisma.linkbot.create({ data: { agencyId, number: NUMBER, numberStatus: "active", calls: "swarmp" } })).id;
  await prisma.user.create({ data: { agencyId, email: `anna-${stamp}@live.test`, passwordHash: "x", firstName: "Anna", lastName: "Smith", mobile: "+447700900889" } });
});

afterEach(async () => {
  for (const s of new Set(sockets.map((x) => x.session))) say(s, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  for (const s of sockets) s.socket.destroy();
  sockets = [];
  accepted = [];
  thinking = [];
  prompts = [];
  sums = { ...summary };
  down = false;
});

after(async () => {
  mock.timers.reset();
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
  server.closeAllConnections();
  server.close();
});

let n = 0;
const event = (e: Record<string, unknown>) => ({ event_id: `e${++n}`, ...e });
function say(session: string, e: Record<string, unknown>, to = sockets.filter((s) => s.session === session && s.open)) {
  const text = frame(JSON.stringify(event(e)));
  for (const s of to) s.socket.write(text);
}
let ms = 0;
const heard = (session: string, delta: string, who: "input" | "output" = "input") => say(session, { type: `session.${who}_transcript.delta`, delta, start_ms: (ms += 100), end_ms: ms + 90 });
const ask = (session: string, id: string) => say(session, { type: "session.delegation.created", offset_ms: ms, delegation: { id, target: "client" } });
const step = async (id: string, s: LiveStep, fields: Record<string, string> = {}) => (await liveStep(id, s, fields, later)).text();
const row = (id: string) => prisma.liveCall.findUniqueOrThrow({ where: { id }, include: { enquiry: true } });
const ring = async (from: string) => (await incomingCall(agencyId, NUMBER, { From: from }, "/x")).text();
const callId = (xml: string) => /x-call=(\w+)/.exec(xml)?.[1] ?? "";
const arrives = (id: string, session: string, startedAt = Date.now()) => incoming({ type: "live.transport.incoming", data: { session_id: session, sip_headers: [{ name: "From", value: "x" }, { name: "X-Call", value: id }] } }, startedAt, later);
const answers = (session: string) => sockets.filter((s) => s.session === session).flatMap((s) => s.sent).filter((s) => s.type === "session.commentary.append");

/** Someone rings, and Swarmp picks up. */
async function answered(from: string, startedAt?: number) {
  const id = callId(await ring(from));
  const session = `live_${id}`;
  await arrives(id, session, startedAt);
  await until("the greeting", () => sockets.find((s) => s.session === session)?.sent.length);
  return { id, session };
}

test("OpenAI's webhook has to be signed, recent and unchanged", () => {
  const now = Math.floor(Date.now() / 1000);
  const headers = (at: number, sig = webhookSignature("w1", String(at), "{}")) => new Headers({ "webhook-id": "w1", "webhook-timestamp": String(at), "webhook-signature": `v1,old v1,${sig}` });
  assert.ok(validWebhook(headers(now), "{}"));
  assert.ok(!validWebhook(headers(now), '{"a":1}'));
  assert.ok(!validWebhook(headers(now - 600), "{}"));
  assert.ok(!validWebhook(headers(now, "nope"), "{}"));
  assert.ok(!validWebhook(new Headers(), "{}"));
});

test("a caller is told it's an AI, books a viewing, is texted it, and it's done in Reception", async () => {
  const p = await prisma.property.create({ data: { agencyId, address: "14 Cotham Grove, Bristol", postcode: "BS6 6AL", market: "LET", price: 1500, bedrooms: 2, status: "AVAILABLE" } });
  const at = londonTime(addDays(londonDay(), 3), "10:20")!;
  const slot = await prisma.viewing.create({ data: { agencyId, propertyId: p.id, startAt: at, endAt: new Date(at.getTime() + 20 * 60_000) } });
  const xml = await ring(PRIYA);
  assert.match(xml, /our AI assistant\. It keeps a written note/);
  assert.match(xml, /<Dial[^>]*timeLimit="900"[^>]*><Sip[^>]*statusCallback="[^"]*\/ended"[^>]*>sip:proj_test@sip\.api\.openai\.com;secure=true\?x-call=\w+<\/Sip>/);
  const id = callId(xml);
  const session = `live_${id}`;
  await arrives(id, session);
  await arrives(id, session);
  assert.equal(accepted.length, 1, "answered once, however often OpenAI says so");
  const { session: opts } = accepted[0] as unknown as { session: { type: string; model: string; instructions: string; delegation: unknown } };
  assert.deepEqual([opts.type, opts.model, opts.delegation], ["live", "gpt-live-1.2", { type: "client" }]);
  assert.match(opts.instructions, /Live & Let/);
  await until("the greeting", () => sockets[0]?.sent[0]?.type === "session.instructions.append");

  heard(session, "Hello, how can I help?", "output");
  heard(session, "Can I see 14 Cotham");
  heard(session, " Grove at 10:20? I'm Priya Shah.");
  thinking = [{ tool: "book_viewing", input: { address: p.address, time: slotLabel(at), name: "Priya Shah" } }, { text: "You're booked in." }];
  ask(session, "d1");
  ask(session, "d1");
  await until("the answer", () => answers(session).length);
  assert.deepEqual([answers(session)[0]!.delegation_id, answers(session)[0]!.content], ["d1", "You're booked in."]);
  assert.match(prompts[0]!, /Caller: Can I see 14 Cotham Grove at 10:20/);
  assert.equal((await prisma.viewing.findUniqueOrThrow({ where: { id: slot.id } })).status, "BOOKED");
  assert.equal((await row(id)).enquiry?.status, "AI", "not NEW, so nothing else in Reception takes it mid-call");
  assert.match(texts.at(-1)!.body, /Your viewing at 14 Cotham Grove, Bristol is booked/);

  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  const done = await row(id);
  assert.equal(answers(session).length, 1);
  assert.deepEqual([done.status, done.enquiry!.status, done.enquiry!.name, done.enquiry!.message], ["ENDED", "DONE", "Priya Shah", "They rang about a flat."]);
  assert.match(done.enquiry!.outcome!, /^Viewing at 14 Cotham Grove/);
  assert.deepEqual((done.lines as { who: string }[]).map((l) => l.who), ["swarmp", "caller"]);
});

test("a repair needs the address said, and then someone in Teamline to send", async () => {
  const p = await prisma.property.create({ data: { agencyId, address: "9 Aberdeen Road, Bristol", postcode: "BS6 6HX", market: "LET", price: 1200, bedrooms: 1, status: "LET" } });
  await prisma.tenancy.create({ data: { agencyId, propertyId: p.id, tenants: "Sam Reed", phone: TENANT, startOn: new Date("2026-01-01"), rent: 1200 } });
  const { id, session } = await answered(TENANT);
  heard(session, "My tap drips.");
  thinking = [{ tool: "repair_times", input: { address: "12 Other Street" } }, { text: "What's the address?" }];
  ask(session, "r1");
  await until("the first answer", () => answers(session).length === 1);
  assert.equal(await prisma.repair.count({ where: { agencyId } }), 0);
  assert.doesNotMatch(prompts.join(), /Aberdeen|Sam Reed/, "nobody is told what's on the tenancy");
  heard(session, "It's 9 Aberdeen Road.");
  thinking = [{ tool: "log_repair", input: { address: "9 Aberdeen Road", title: "Tap dripping", details: "Kitchen tap", urgent: false } }, { text: "That's logged." }];
  ask(session, "r2");
  await until("the second answer", () => answers(session).length === 2);
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  const e = (await row(id)).enquiry!;
  assert.deepEqual([await prisma.repair.count({ where: { agencyId } }), e.status, e.pickReason], [1, "TEAM", "Swarmp logged a repair. Arrange the visit"]);
  assert.equal(await prisma.inboxItem.count({ where: { enquiryId: e.id } }), 1);
});

test("someone who smells gas is told what to do at once, and Teamline gets it as urgent", async () => {
  const { id, session } = await answered("+447700900883");
  heard(session, "There's a smell of gas in the kitchen");
  const warning = await until("the warning", () => sockets[0]!.sent.find((s) => s.content?.includes("0800 111 999")));
  assert.equal(warning.type, "session.instructions.append");
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  const e = (await row(id)).enquiry!;
  assert.deepEqual([e.status, e.urgent, e.pickReason], ["TEAM", true, "Sounds urgent"]);
});

test("asking for a person rings the office, and says so when nobody answers", async () => {
  const { id, session } = await answered("+447700900884");
  heard(session, "Can I talk to Anna about my lease?");
  thinking = [{ tool: "put_through", input: {} }, { text: "Putting you through now." }];
  ask(session, "p1");
  await until("the hang up", () => rest.includes(`hangup ${session}`));
  assert.match(await step(id, "after", { DialCallStatus: "completed" }), new RegExp(`callerId="\\${NUMBER}"[^>]*><Number[^>]*>\\${OFFICE}</Number>`));
  await step(id, "ended", { CallStatus: "completed" });
  assert.equal((await row(id)).status, "TALKING", "being put through isn't the end");
  assert.match(await step(id, "through", { DialCallStatus: "no-answer" }), /nobody can take your call/);
  await settle();
  const e = (await row(id)).enquiry!;
  assert.ok((await row(id)).handedAt, "when Swarmp left is kept, so time with the office isn't counted as talking");
  assert.deepEqual([e.status, e.pickReason], ["TEAM", "Asked for a person, but nobody at the office answered"]);

  // The office's phone is diverted to this number: it's engaged, not answered again.
  assert.match(await ring(NUMBER), /<Reject reason="busy"\/>/);
});

test("one server hands a call to the next without losing or repeating anything", async () => {
  const { id, session } = await answered("+447700900885", Date.now() - 230_000);
  heard(session, "Do you have anything in Clifton?");
  await until("the next server", () => sockets.length === 2);
  const repeat = { type: "session.input_transcript.delta", event_id: "again", delta: "Do you have anything in Clifton?", start_ms: ms, end_ms: ms + 90 };
  say(session, repeat, [sockets[1]!]);
  await until("the first to leave", () => !sockets[0]!.open);
  heard(session, " Two bedrooms.");
  thinking = [{ text: "Nothing in Clifton just now." }];
  ask(session, "h1");
  await until("the answer", () => answers(session).length);
  assert.equal(sockets[1]!.sent.at(-1)!.content, "Nothing in Clifton just now.");
  assert.equal(await takeOver(id, "", Date.now()), null);
  assert.equal(await takeOver(id, "guess", Date.now()), null);
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  const done = await row(id);
  assert.equal(done.status, "ENDED");
  assert.deepEqual(done.lines, [{ who: "caller", text: "Do you have anything in Clifton? Two bedrooms." }]);
});

test("if OpenAI doesn't pick up, or today's limit is reached, the office is rung as before", async () => {
  down = true;
  const id = callId(await ring("+447700900886"));
  await arrives(id, `live_${id}`);
  assert.equal((await row(id)).status, "FAILED");
  assert.match(await step(id, "after", { DialCallStatus: "failed" }), /Putting you through to the office/);
  await arrives("nobody", "live_stranger");
  assert.ok(rest.includes("reject live_stranger"));
  process.env.LIVE_CALLS_PER_DAY = "1";
  assert.match(await ring("+447700900887"), /Putting you through to the office/);
  delete process.env.LIVE_CALLS_PER_DAY;
  assert.match(await ring("+447700900889"), /Putting you through to the office/, "Teamline wants the office");
});

test("the office can be rung first, with Swarmp when nobody answers", async () => {
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { calls: "missed" } });
  assert.match(await ring("+447700900888"), /Putting you through to the office/);
  const missed = await (await incomingCall(agencyId, NUMBER, { From: "+447700900888", DialCallStatus: "no-answer" }, "/x")).text();
  assert.match(missed, /nobody can come to the phone[\s\S]*<Sip/);
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { calls: "swarmp" } });
});

test("Swarmp picks up Reception's own number, whoever answers Swarmp Push's", async () => {
  const RECEPTION = "+447700900879";
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { calls: "office", enabled: false, receptionNumber: RECEPTION, receptionNumberStatus: "active" } });
  const to = async (line: string, from: string) => (await incomingCall(agencyId, line, { From: from }, "/x")).text();
  assert.match(await to(RECEPTION, "+447700900878"), /our AI assistant[\s\S]*<Sip/);
  assert.match(await to(NUMBER, "+447700900878"), /Putting you through to the office/);
  // Teamline trying it, even after missing a call from Swarmp Push, meets Swarmp too. If OpenAI never hears of the call, that's kept.
  const anna = await prisma.user.create({ data: { agencyId, email: `${crypto.randomUUID()}@x.test`, passwordHash: "x", firstName: "Anna", lastName: "Team", mobile: "+447700900877" } });
  const missedCall = await prisma.pushCall.create({ data: { agencyId, userId: anna.id, phone: anna.mobile!, message: "Hello", status: "NO_ANSWER" } });
  const tried = await to(RECEPTION, anna.mobile!);
  assert.match(tried, /our AI assistant[\s\S]*<Sip/);
  await step(callId(tried), "after", { DialCallStatus: "failed", DialSipResponseCode: "404" });
  assert.equal((await row(callId(tried))).error, "OpenAI never told Tenurage about the call (failed 404)");
  await prisma.pushCall.delete({ where: { id: missedCall.id } });
  await prisma.user.delete({ where: { id: anna.id } });
  // The office's phone is diverted to Reception, and Swarmp Push is ringing the office.
  assert.match(await to(RECEPTION, NUMBER), /<Reject/);
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { receptionCalls: "office" } });
  assert.match(await to(RECEPTION, "+447700900878"), new RegExp(`Putting you through[\\s\\S]*callerId="\\${RECEPTION}"`));
  await prisma.linkbot.update({ where: { id: linkbotId }, data: { calls: "swarmp", enabled: true, receptionNumber: null, receptionNumberStatus: "none" } });
});

test("a withheld number can leave a message once there's a number to ring", async () => {
  const { id, session } = await answered("+266696687");
  assert.equal((await row(id)).phone, null);
  heard(session, "I'd like to complain. It's Tom, 0117 900 0077.");
  thinking = [{ tool: "pass_on", input: { message: "Tom is unhappy with the inspection", name: "Tom", callback: "0117 900 0077" } }, { text: "I've passed that on." }];
  ask(session, "w1");
  await until("the answer", () => answers(session).length);
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  const e = (await row(id)).enquiry!;
  assert.deepEqual([e.status, e.name, e.phone, e.kind], ["TEAM", "Tom", "+441179000077", "complaint"]);
  assert.match(e.message, /For the team: Tom is unhappy with the inspection\./);
});

test("someone Swarmp Push rings hears the message exactly, then can talk about it", async () => {
  const push = await prisma.pushCall.create({ data: { agencyId, name: "Lee", phone: "+447700900890", message: "Your keys are ready." } });
  const xml = await (await callStep(push.id, "gate", { Digits: "1" }, later)).text();
  assert.match(xml, /Your keys are ready\.[\s\S]*talk to our AI assistant[\s\S]*<Sip/);
  const id = callId(xml);
  const session = `live_${id}`;
  await arrives(id, session);
  await until("the greeting", () => sockets[0]?.sent.length);
  heard(session, "I'll come at five.");
  sums = { summary: "Lee will collect the keys at five.", name: "Lee", needsPerson: "Have the keys ready at five" };
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  assert.equal((await prisma.pushCall.findUniqueOrThrow({ where: { id: push.id } })).reply, "Lee will collect the keys at five.");
  const e = (await row(id)).enquiry!;
  assert.deepEqual([e.status, e.pickReason, e.message], ["TEAM", "Have the keys ready at five", "Lee will collect the keys at five.\n\nFor the team: Have the keys ready at five."]);
  // If Swarmp can't come to the phone, they can still answer.
  const again = callId(await (await callStep(push.id, "gate", { Digits: "1" }, later)).text());
  assert.match(await step(again, "after", { DialCallStatus: "failed" }), /<Gather[\s\S]*To reply, speak now/);
});

test("talking takes credits, and without credits or the plan for it the office is rung as before", async () => {
  const where = { agencyId, kind: "calls" };
  await prisma.creditUse.deleteMany({ where });
  const { id, session } = await answered("+447700900887");
  await prisma.liveCall.update({ where: { id }, data: { answeredAt: new Date(Date.now() - 30_000) } });
  say(session, { type: "session.closed", reason: "remote_hangup" });
  await settle();
  assert.equal((await row(id)).status, "ENDED");
  // They said nothing, but the line and the voice were on: one minute at $0.065, at 80p and twice over.
  assert.deepEqual((await prisma.creditUse.findMany({ where })).map((c) => [c.amount, c.times]), [[104_000, 1]]);

  await prisma.creditUse.updateMany({ where, data: { amount: 10_000_000 } });
  assert.match(await ring("+447700900888"), /Putting you through to the office/);
  await prisma.creditUse.deleteMany({ where });
  await prisma.agency.update({ where: { id: agencyId }, data: { plan: "mega" } });
  assert.match(await ring("+447700900889"), /Putting you through to the office/);
  await prisma.agency.update({ where: { id: agencyId }, data: { plan: "ultra" } });
});
