import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";

import { prisma } from "@/lib/db";
import { creditsUsed } from "@/lib/plans/usage";
import { id, optional, shape, str } from "@/lib/schema";

import { aiAvailable, aiTurn, modelChoices, OutOfCredits, type AiMessage, type Tool } from "./index";

// The same turn on every provider, against stand-ins that answer in each one's
// own format: it streams, runs a tool, sends the result back with whatever has
// to go with it, reads a picture and a PDF, and moves to the next provider
// when one is down.

type Body = Record<string, never> & { [k: string]: unknown };
let server: Server;
const asked: { path: string; body: Body }[] = [];
let down = new Set<string>();
let refuse = false;
let pays: { agencyId: string; on: "swarmp" };

const sse = (events: unknown[]) => events.map((e) => `event: ${(e as { type?: string }).type ?? "message"}\ndata: ${JSON.stringify(e)}\n\n`).join("");
const usage = { input_tokens: 1, output_tokens: 1 };

function claude(second: boolean) {
  const block = second ? { type: "text", text: "" } : { type: "tool_use", id: "toolu_1", name: "look", input: {} };
  const deltas = second ? [{ type: "text_delta", text: "It's " }, { type: "text_delta", text: "free." }] : [{ type: "input_json_delta", partial_json: '{"what":"flat"}' }];
  return sse([
    { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "stand-in", content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: "content_block_start", index: 0, content_block: block },
    ...deltas.map((delta) => ({ type: "content_block_delta", index: 0, delta })),
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: refuse ? "refusal" : second ? "end_turn" : "tool_use", stop_sequence: null }, usage },
    { type: "message_stop" },
  ]);
}

function gpt(second: boolean) {
  if (refuse) return sse([{ type: "response.refusal.delta", delta: "No" }, { type: "response.completed", response: { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "No" }] }] } }]);
  const output = second ? [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "It's free." }] }] : [{ type: "reasoning", id: "rs_1", encrypted_content: "sealed", summary: [] }, { type: "function_call", call_id: "call_1", name: "look", arguments: '{"what":"flat","where":null}' }];
  return sse([...(second ? [{ type: "response.output_text.delta", delta: "It's " }, { type: "response.output_text.delta", delta: "free." }] : []), { type: "response.completed", response: { status: "completed", output } }]);
}

function gemini(second: boolean) {
  if (refuse) return sse([{ promptFeedback: { blockReason: "SAFETY" } }]);
  const chunk = (parts: unknown[], finishReason?: string) => ({ candidates: [{ content: { role: "model", parts }, ...(finishReason ? { finishReason } : {}) }] });
  return second ? sse([chunk([{ text: "It's " }]), chunk([{ text: "free." }], "STOP")]) : sse([chunk([{ functionCall: { name: "look", args: { what: "flat" } }, thoughtSignature: "signed" }], "STOP")]);
}

function chat(second: boolean) {
  if (refuse) return sse([{ choices: [{ delta: {}, finish_reason: "content_filter" }] }]);
  const chunk = (delta: unknown, finish_reason: string | null = null) => ({ choices: [{ delta, finish_reason }] });
  return (second ? sse([chunk({ content: "It's " }), chunk({ content: "free." }, "stop")]) : sse([chunk({ tool_calls: [{ index: 0, id: "c1", function: { name: "look", arguments: '{"wh' } }] }), chunk({ tool_calls: [{ index: 0, function: { arguments: 'at":"flat"}' } }] }, "tool_calls")])) + "data: [DONE]\n\n";
}

const KEYS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "AI_COMPATIBLE_URL", "AI_COMPATIBLE_MODEL", "AI_MODEL"];
const SECOND = /tool_result|function_call_output|functionResponse|tool_call_id/;

before(async () => {
  pays = { agencyId: (await prisma.agency.create({ data: { name: "Asker", slug: `ai-${Date.now()}` } })).id, on: "swarmp" };
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const path = req.url ?? "";
      const who = path.includes("/v1/messages") ? "anthropic" : path.includes("/responses") ? "openai" : path.includes("GenerateContent") ? "google" : "other";
      asked.push({ path: who, body: JSON.parse(raw) as Body });
      if (down.has(who)) return res.writeHead(400).end("down");
      res.setHeader("Content-Type", "text/event-stream");
      const second = SECOND.test(raw);
      res.end({ anthropic: claude, openai: gpt, google: gemini, other: chat }[who]!(second));
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { ANTHROPIC_BASE_URL: url, OPENAI_BASE_URL: `${url}/openai`, GEMINI_BASE_URL: `${url}/gemini` });
});
beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
  asked.length = 0;
  down = new Set();
  refuse = false;
});
after(async () => {
  server.close();
  await prisma.agency.delete({ where: { id: pays.agencyId } });
  await prisma.$disconnect();
});

const setUp: Record<string, () => void> = {
  anthropic: () => void (process.env.ANTHROPIC_API_KEY = "test"),
  openai: () => void (process.env.OPENAI_API_KEY = "test"),
  google: () => void (process.env.GEMINI_API_KEY = "test"),
  other: () => {
    process.env.AI_COMPATIBLE_URL = `${process.env.ANTHROPIC_BASE_URL}/other`;
    process.env.AI_COMPATIBLE_MODEL = "local";
  },
};

const looked: Record<string, unknown>[] = [];
const tools: Record<string, Tool<null>> = {
  look: { description: "Look something up", input: shape({ what: str("What"), where: optional(id("Where")) }), run: async (i) => (looked.push(i), { free: true }) },
};
const question: AiMessage[] = [
  {
    role: "user",
    content: [
      { type: "text", text: "Is the flat free?" },
      { type: "file", name: "flat.png", mediaType: "image/png", data: new Uint8Array([1, 2, 3]) },
      { type: "file", name: "lease.pdf", mediaType: "application/pdf", data: new Uint8Array([4, 5, 6]) },
      { type: "file", name: "notes.txt", mediaType: "text/plain", data: new TextEncoder().encode("Two beds") },
    ],
  },
];

for (const who of Object.keys(setUp)) {
  test(`${who}: streams, runs a tool, sends the result back and reads files`, async () => {
    setUp[who]!();
    looked.length = 0;
    const pieces: string[] = [];
    const used: string[] = [];
    const said = await aiTurn({ system: "You help.", messages: question, tools, ctx: null, pays, onText: (t) => pieces.push(t), onTool: (n) => used.push(n) });
    assert.equal(said, "It's free.");
    assert.equal(pieces.join(""), "It's free.");
    assert.ok(pieces.length > 1, "it streams");
    assert.deepEqual(used, ["look"]);
    assert.deepEqual(looked, [{ what: "flat" }]);
    assert.equal(asked.length, 2);
    const first = JSON.stringify(asked[0]!.body);
    assert.ok(first.includes("AQID"), "the picture goes");
    assert.ok(first.includes("Two beds"), "text files go as text");
    assert.ok(who === "other" ? first.includes("can't be opened") : first.includes("BAUG"), "the PDF goes, or it's told it can't be read");
    const second = JSON.stringify(asked[1]!.body);
    if (who === "openai") assert.ok(second.includes("sealed"), "its reasoning goes back");
    if (who === "google") assert.ok(second.includes("signed"), "its signature goes back");
    assert.ok(second.includes('\\"free\\":true'));
  });

  test(`${who}: a refusal gives back nothing`, async () => {
    setUp[who]!();
    refuse = true;
    assert.equal(await aiTurn({ system: "", messages: question, tools, ctx: null, pays, onText: () => {} }), null);
  });
}

test("with no key there's no AI, and AI_MODEL puts the usual one first", () => {
  assert.equal(aiAvailable(), false);
  assert.deepEqual(modelChoices(), []);
  setUp.anthropic!();
  setUp.openai!();
  assert.match(modelChoices()[0]!.key, /^anthropic:/);
  process.env.AI_MODEL = "openai:gpt-6.2-sol";
  assert.equal(modelChoices()[0]!.key, "openai:gpt-6.2-sol");
  assert.equal(new Set(modelChoices().map((m) => m.key)).size, modelChoices().length);
});

test("the model picked is the one asked, and another provider answers when it's down", async () => {
  setUp.anthropic!();
  setUp.openai!();
  setUp.google!();
  const ask = (model?: string) => aiTurn({ system: "", messages: question, tools, ctx: null, pays, model, onText: () => {} });
  assert.equal(await ask("google:gemini-3.8-flash"), "It's free.");
  assert.deepEqual([...new Set(asked.map((a) => a.path))], ["google"]);
  asked.length = 0;
  down = new Set(["google", "anthropic"]);
  assert.equal(await ask("google:gemini-3.8-flash"), "It's free.");
  assert.deepEqual([...new Set(asked.map((a) => a.path))], ["google", "anthropic", "openai"]);
  down = new Set(["google", "anthropic", "openai"]);
  await assert.rejects(ask());
});

test("each answer is counted once, however many steps, and nobody is asked once the credits are gone", async () => {
  setUp.anthropic!();
  const where = { agencyId: pays.agencyId };
  await prisma.creditUse.deleteMany({ where });
  await aiTurn({ system: "", messages: question, tools, ctx: null, pays, onText: () => {} });
  assert.equal(asked.length, 2, "two steps");
  // Each step reads 1 token at $4 a million and writes 1 at $20: 24 millionths of a dollar, at 80p and twice over, rounded up.
  assert.deepEqual((await prisma.creditUse.findMany({ where })).map((c) => [c.kind, c.amount, c.times]), [["swarmp", 78, 1]]);
  await prisma.creditUse.updateMany({ where, data: { amount: 10_000_000 } });
  asked.length = 0;
  await assert.rejects(aiTurn({ system: "", messages: question, tools, ctx: null, pays }), OutOfCredits);
  assert.equal(asked.length, 0);
  // A caller on the line isn't left in silence.
  assert.equal(await aiTurn({ system: "", messages: question, tools, ctx: null, pays: { ...pays, anyway: true }, onText: () => {} }), "It's free.");
  assert.ok((await creditsUsed(pays.agencyId)).used > 10);
});
