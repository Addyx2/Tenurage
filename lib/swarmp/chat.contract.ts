import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { prisma } from "@/lib/db";
import { saveFile } from "@/lib/files/store";

import { chatList, readSwarmpChat, talkToSwarmp } from "./chat";
import type { Ask, ChatEvent } from "./types";

// Conversations with Swarmp against a real database and a stand-in AI that
// follows a script: nothing changes until it's approved, it carries on
// afterwards knowing what happened, and nobody sees or answers anyone else's.

type Reply = { say?: string; call?: [string, Record<string, unknown>][] };
type User = Parameters<typeof talkToSwarmp>[0];
let server: Server;
let script: Reply[] = [];
const heard: string[] = [];
const dir = mkdtempSync(join(tmpdir(), "swarmp-"));
let sam: User;
let ana: User;
let outsider: User;
let propertyId = "";

const person = async (agencyId: string, name: string, role: "ADMIN" | "NEGOTIATOR"): Promise<User> => prisma.user.create({ data: { agencyId, email: `${name.toLowerCase()}-${Date.now()}@chat.test`, passwordHash: "x", firstName: name, lastName: "Test", role }, include: { agency: true } });

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      heard.push(raw);
      const r = script.shift() ?? { say: "Nothing more to do." };
      const chunk = (delta: unknown, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
      res.setHeader("Content-Type", "text/event-stream");
      if (r.say) res.write(chunk({ content: r.say }));
      r.call?.forEach(([name, input], index) => res.write(chunk({ tool_calls: [{ index, id: `c${heard.length}-${index}`, function: { name, arguments: JSON.stringify(input) } }] })));
      res.end(chunk({}, r.call ? "tool_calls" : "stop"));
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "AI_MODEL", "BLOB_READ_WRITE_TOKEN"]) delete process.env[k];
  Object.assign(process.env, { AI_COMPATIBLE_URL: `http://localhost:${(server.address() as { port: number }).port}`, AI_COMPATIBLE_MODEL: "script", FILES_DIR: dir });
  const agency = await prisma.agency.create({ data: { name: "Chat Lettings", slug: `chat-${Date.now()}` } });
  const other = await prisma.agency.create({ data: { name: "Other", slug: `chat-other-${Date.now()}` } });
  sam = await person(agency.id, "Sam", "NEGOTIATOR");
  ana = await person(agency.id, "Ana", "ADMIN");
  outsider = await person(other.id, "Out", "ADMIN");
  propertyId = (await prisma.property.create({ data: { agencyId: agency.id, market: "LET", address: "14 Cotham Grove, Bristol", postcode: "BS6 6AL", kind: "flat", bedrooms: 2, price: 1450 } })).id;
});
beforeEach(() => {
  script = [];
  heard.length = 0;
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [sam.agencyId, outsider.agencyId] } } });
  await prisma.$disconnect();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

async function talk(user: User, ask: Ask, signal?: AbortSignal) {
  const events: ChatEvent[] = [];
  await talkToSwarmp(user, ask, (e) => events.push(e), signal);
  const of = <T extends ChatEvent["t"]>(t: T) => events.filter((e): e is Extract<ChatEvent, { t: T }> => e.t === t);
  return { of, chatId: of("chat")[0]?.chat.id, answer: of("answer")[0]?.messages ?? [], text: of("text").map((e) => e.piece).join("") };
}
const price = async () => (await prisma.property.findUniqueOrThrow({ where: { id: propertyId } })).price;

test("a change waits for approval, runs once, and Swarmp carries on knowing how it went", async () => {
  script = [{ say: "Looking.", call: [["find", { query: "Cotham" }]] }, { call: [["update_property", { propertyId, price: 1500 }]] }, { say: "Waiting for your approval." }];
  const first = await talk(sam, { text: "Put Cotham Grove up to 1500", page: `/properties/${propertyId}` });
  assert.ok(first.chatId);
  assert.equal(first.text, "Looking.\n\nWaiting for your approval.");
  assert.deepEqual(first.answer.map((m) => m.proposal?.status), [undefined, "pending"]);
  assert.match(first.answer[1]!.body, /14 Cotham Grove/);
  assert.equal(await price(), 1450);
  assert.ok(heard[0]!.includes(`On their screen: the property 14 Cotham Grove, Bristol (propertyId ${propertyId})`));

  heard.length = 0;
  script = [{ say: "Done, it's 1500 now." }];
  const id = first.answer[1]!.id;
  const [a, b] = await Promise.all([talk(sam, { decide: { ids: [id], approve: true } }), talk(sam, { decide: { ids: [id], approve: true } })]);
  assert.equal(a.of("decided").length + b.of("decided").length, 1, "two presses make one change");
  assert.equal(await price(), 1500);
  assert.equal([...a.answer, ...b.answer][0]?.body, "Done, it's 1500 now.");
  assert.ok(heard[0]!.includes("They approved it. It worked"));
  const seen = await readSwarmpChat(sam, first.chatId!);
  assert.equal(seen?.messages.find((m) => m.id === id)?.proposal?.result?.ok, true);
});

test("declining changes nothing and asks nothing more, and the next message knows", async () => {
  script = [{ call: [["update_property", { propertyId, price: 1 }]] }, { say: "Ready." }];
  const first = await talk(sam, { text: "Make it a pound" });
  heard.length = 0;
  const no = await talk(sam, { decide: { ids: [first.answer.at(-1)!.id], approve: false } });
  assert.equal(no.of("decided")[0]?.message.proposal?.status, "declined");
  assert.equal(heard.length, 0);
  await talk(sam, { chatId: first.chatId, text: "What did I say?" });
  assert.ok(heard[0]!.includes("They declined it."));
  assert.notEqual(await price(), 1);
});

test("nobody else can read, answer or add to a conversation, in the agency or out of it", async () => {
  script = [{ call: [["update_property", { propertyId, price: 2 }]] }, { say: "Ready." }];
  const first = await talk(sam, { text: "Private to Sam" });
  for (const user of [ana, outsider]) {
    assert.equal(await readSwarmpChat(user, first.chatId!), null);
    assert.equal((await talk(user, { decide: { ids: [first.answer.at(-1)!.id], approve: true } })).of("decided").length, 0);
    assert.equal((await talk(user, { chatId: first.chatId, text: "Hello" })).of("error").length, 1);
    assert.ok(!(await chatList(user)).some((c) => c.id === first.chatId));
  }
  assert.notEqual(await price(), 2);
});

test("a negotiator isn't offered admin changes, and an admin is", async () => {
  await talk(sam, { text: "Add someone" });
  await talk(ana, { text: "Add someone" });
  assert.ok(!heard[0]!.includes('"add_team_member"'));
  assert.ok(heard[1]!.includes('"add_team_member"'));
});

test("files go to the AI, stay with the message, and can't be another agency's", async () => {
  const save = async (u: User, name: string, body: string) => {
    const r = await saveFile(u.agencyId, { name, bytes: new TextEncoder().encode(body), userId: u.id, source: "swarmp" });
    assert.ok(r.ok);
    return r.file.id;
  };
  const mine = await save(sam, "notes.txt", "The meter reads 4417");
  const theirs = await save(outsider, "secret.txt", "Do not show");
  const r = await talk(sam, { text: "What does the meter read?", fileIds: [mine, theirs] });
  assert.ok(heard[0]!.includes("4417"));
  assert.ok(!heard[0]!.includes("Do not show"));
  assert.deepEqual(r.of("said")[0]?.message.files.map((f) => f.name), ["notes.txt"]);
});

test("a file it makes and a document it writes land in Docs without waiting", async () => {
  script = [{ call: [["make_file", { name: "arrears.csv", content: "Name,Owed\nTom,£50" }], ["write_document", { title: "Week in review", body: "All quiet." }]] }, { say: "Both are in Docs." }];
  const r = await talk(sam, { text: "Write it up" });
  assert.equal(r.answer.length, 1);
  assert.equal(await prisma.file.count({ where: { agencyId: sam.agencyId, name: "arrears.csv", status: "READY" } }), 1);
  assert.equal(await prisma.document.count({ where: { agencyId: sam.agencyId, title: "Week in review" } }), 1);
});

test("stopping keeps what was written, and with no AI it says so", async () => {
  const stop = new AbortController();
  script = [{ say: "Half an ans", call: [["numbers", {}]] }, { say: "never seen" }];
  const events: ChatEvent[] = [];
  await talkToSwarmp(sam, { text: "Long job" }, (e) => (events.push(e), e.t === "working" && stop.abort()), stop.signal);
  const saved = events.find((e) => e.t === "answer");
  assert.equal(saved?.t === "answer" && saved.messages[0]?.body, "Half an ans");
  const model = process.env.AI_COMPATIBLE_MODEL;
  delete process.env.AI_COMPATIBLE_MODEL;
  assert.match((await talk(sam, { text: "Hello" })).answer[0]!.body, /switched on in Tenurage yet/);
  process.env.AI_COMPATIBLE_MODEL = model;
});

test("a skill's steps are read when it's opened, and the conversation remembers which one", async () => {
  script = [{ call: [["use_skill", { skill: "Landlord update" }]] }, { say: "Which property?" }];
  const first = await talk(sam, { text: "Use the “Landlord update” skill." });
  assert.ok(heard[0]!.includes("- landlord-update: Landlord update."));
  assert.ok(heard[1]!.includes("no more than 200 words"));
  assert.ok(!heard[0]!.includes("The last skill you opened"));
  heard.length = 0;
  script = [{ say: "Right." }];
  await talk(sam, { chatId: first.chatId, text: "Cotham Grove" });
  assert.ok(heard[0]!.includes("The last skill you opened here was landlord-update"));
});
