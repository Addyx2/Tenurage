import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import sharp from "sharp";

import { calendarItems } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { deleteFile, saveFile } from "@/lib/files/store";
import { fileHref } from "@/lib/files/types";
import { saveRepair } from "@/lib/maintenance/store";
import { READS, runChange } from "@/lib/office";
import { onScreen } from "@/lib/swarmp/page";
import type { Actor } from "@/lib/swarmp/action";
import { addDays, londonDay, londonTime } from "@/lib/time";
import { recogniseRoom } from "@/lib/walkthroughs/recognise";
import { newPlan } from "@/lib/walkthroughs/rules";
import { checkSeal, sealOf } from "@/lib/walkthroughs/seal";

import { lookUp, nameFromPhotos } from "./lookup";
import { checkRecalls, tickRecalls } from "./recalls";
import type { Found, Recall } from "./rules";
import { schedulePdf } from "./schedule";
import { assetGone, clearRecall, confirmAssets, deleteAsset, saveAsset, saveCover, setAssetTypedPrice, settleFound } from "./store";
import { bringIn, notSeenYet, seenHere, waiting } from "./walkthroughs";

// Assets against a real database, with stand-ins for the AI, the searches and GOV.UK.

const dir = mkdtempSync(join(tmpdir(), "tenurage-assets-"));
const stamp = Date.now();
let by: Actor;
let other: Actor;
let propertyId = "";
let server: Server;
let script: { name: string; input: object }[][] = [];
let asked = "";
let recallsAsked: string[] = [];
let govDown = false;

const base = { category: "appliance", belongsTo: "landlord" };
const get = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id }, include: { notes: { orderBy: { createdAt: "asc" } } } });
async function add(name: string, more: Record<string, string> = {}, who = by) {
  const r = await saveAsset(who, { ...base, propertyId, name, ...more });
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.id;
}

/** Claude, doing the next step of the script, as one answer or streamed. */
function answer(raw: string): string {
  const uses = script.shift() ?? [];
  const content = uses.length ? uses.map((u, i) => ({ type: "tool_use", id: `t${stamp}${script.length}${i}`, name: u.name, input: u.input })) : [{ type: "text", text: "Done" }];
  const message = { id: "m", type: "message", role: "assistant", model: "stand-in", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  if (!JSON.parse(raw).stream) return JSON.stringify({ ...message, content, stop_reason: uses.length ? "tool_use" : "end_turn" });
  const events = [
    { type: "message_start", message: { ...message, content: [], stop_reason: null } },
    ...content.flatMap((c, index) => ["name" in c
      ? [{ type: "content_block_start", index, content_block: { ...c, input: {} } }, { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(c.input) } }]
      : [{ type: "content_block_start", index, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index, delta: { type: "text_delta", text: "Done" } }], [{ type: "content_block_stop", index }]].flat()),
    { type: "message_delta", delta: { stop_reason: uses.length ? "tool_use" : "end_turn", stop_sequence: null }, usage: message.usage },
    { type: "message_stop" },
  ];
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
}

before(async () => {
  process.env.FILES_DIR = dir;
  for (const k of ["BLOB_READ_WRITE_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "AI_COMPATIBLE_URL", "AI_MODEL", "SERPAPI_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      if (url.pathname === "/api/search.json") {
        recallsAsked.push(url.searchParams.get("q")!);
        if (govDown) return res.writeHead(503).end();
        return res.end(JSON.stringify({ results: [{ title: "Product Recall: Hotbrand Tumble Dryer (2601-0001)", link: "/product-safety-alerts-reports-recalls/hotbrand", description: "Fire risk", public_timestamp: "2026-01-05T10:00:00Z" }, { title: "Product Recall: Hotbrand Toaster", link: "/x", public_timestamp: "2026-01-05T10:00:00Z" }] }));
      }
      if (url.pathname === "/search.json") return res.end(JSON.stringify(url.searchParams.get("engine") === "google_shopping" ? { shopping_results: [{ title: "Dryer 8kg", source: "Shop A", price: "£399.00", extracted_price: 399, product_link: "https://a.example/1" }, { title: "Dryer 7kg", source: "Shop B", price: "£299.99", extracted_price: 299.99, product_link: "https://b.example/1" }] } : { organic_results: [{ title: "How long dryers last", link: "https://guide.example/dryers", snippet: "About 13 years" }] }));
      asked = raw;
      if (JSON.parse(raw).stream) res.setHeader("Content-Type", "text/event-stream");
      else res.setHeader("Content-Type", "application/json");
      res.end(answer(raw));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { SERPAPI_URL: url, ANTHROPIC_BASE_URL: url, GOVUK_URL: url });
  const make = async (slug: string) => {
    const a = await prisma.agency.create({ data: { name: slug, slug: `${slug}-${stamp}`, users: { create: { email: `${slug}-${stamp}@example.com`, passwordHash: "x", firstName: "Ada", lastName: "Bell", role: "NEGOTIATOR" } }, properties: { create: { market: "LET", address: `1 ${slug} Road, Bristol`, postcode: "BS6 5QX", price: 1000 } } }, include: { users: true, properties: true } });
    return { by: a.users[0]!, propertyId: a.properties[0]!.id };
  };
  ({ by, propertyId } = await make("assets"));
  other = (await make("assets-other")).by;
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [by.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

test("an asset stands on its own, keeps its history, and stays in its agency", async () => {
  const id = await add("Sofa", { category: "furniture", room: "Lounge", price: "£420" });
  assert.deepEqual([(await get(id)).pricePence, (await get(id)).priceSource, (await get(id)).fixed], [42000, "typed", false]);
  assert.equal((await get(await add("Radiator", { category: "system" }))).fixed, true);
  const save = (v: Record<string, string>, who = by) => saveAsset(who, { ...base, recordId: id, name: "Sofa", room: "Lounge", ...v });
  assert.ok((await save({ brand: "Plain", boughtOn: "2025-01-02" })).ok);
  assert.match((await get(id)).notes.at(-1)!.body, /make: Plain; bought: /);
  for (const bad of [{ name: "" } as Record<string, string>, { boughtOn: addDays(londonDay(), 2) }, { boughtOn: "2026-02-30" }, { quantity: "0" }, { belongsTo: "nobody" }, { link: "javascript:alert(1)" }, { link: "/docs/files/aaaaaaaaaaaaaaaa" }, { lifeYears: "0" }]) assert.equal((await save(bad)).ok, false, JSON.stringify(bad));
  for (const r of [save({}, other), assetGone(other, id, { why: "x" }), setAssetTypedPrice(other, id, { price: "1", receipt: "" }), saveCover(other, propertyId, {}), saveAsset(other, { ...base, propertyId, name: "X" })]) assert.equal((await r).ok, false);
  assert.equal((await deleteAsset(by, id)).ok, false, "a real record needs an admin");
  assert.equal((await assetGone(by, id, { why: " " })).ok, false);
  assert.ok((await assetGone(by, id, { why: "Taken to the tip" })).ok);
  assert.equal((await get(id)).status, "GONE");
  assert.ok((await deleteAsset({ ...by, role: "ADMIN" }, id)).ok);
});

test("Swarmp looks an asset up, and nothing counts until a person uses it", async () => {
  const id = await add("Tumble dryer", { boughtOn: "2024-01-01" });
  assert.equal((await lookUp(by.agencyId, id)).ok, false, "no AI yet");
  process.env.ANTHROPIC_API_KEY = "test";
  assert.equal((await lookUp(by.agencyId, id)).ok, false, "nothing to look with");
  process.env.SERPAPI_KEY = "test";
  const report = { price: 2, lastsYears: 13, lastsFrom: "https://guide.example/dryers", details: "Needs its filter cleaned.", sources: ["https://guide.example/dryers", "https://made-up.example"], serial: "MADEUP" };
  script = [[{ name: "search_prices", input: { query: "tumble dryer" } }, { name: "search_web", input: { query: "how long" } }], [{ name: "read_page", input: { url: "https://made-up.example" } }], [{ name: "report", input: report }]];
  assert.deepEqual(await lookUp(by.agencyId, id), { ok: true, found: true });
  let a = await get(id);
  const f = a.found as unknown as Found;
  assert.deepEqual([a.pricePence, a.lifeYears, f.price?.pence, f.lifeYears, f.serial, f.sources.length], [null, null, 29999, 13, undefined, 1], "no photo, so no serial number; only pages it was given");
  assert.ok((await prisma.creditUse.count({ where: { agencyId: by.agencyId, kind: "assets" } })) === 1);
  assert.equal((await settleFound(other, id, true)).ok, false);
  assert.ok((await settleFound(by, id, true)).ok);
  assert.equal((await settleFound(by, id, true)).ok, false, "once");
  a = await get(id);
  assert.deepEqual([a.pricePence, a.priceSource, a.priceShop, a.lifeYears, a.lifeFrom, a.found], [29999, "search", "Shop B", 13, "https://guide.example/dryers", null]);

  // A life with no page behind it is left out, and a price that wasn't found can't be named.
  script = [[{ name: "report", input: { price: 9, lastsYears: 99, details: "Trust me." } }]];
  assert.deepEqual(await lookUp(by.agencyId, id), { ok: true, found: false });
  // A receipt outranks what's in the shops.
  await prisma.asset.update({ where: { id }, data: { priceSource: "receipt", pricePence: 10000, found: { at: 1, sources: [], price: { source: "search", title: "x", shop: "y", pence: 5, url: "https://a.example", at: 1 } } } });
  assert.ok((await settleFound(by, id, true)).ok);
  assert.equal((await get(id)).pricePence, 10000);
  delete process.env.SERPAPI_KEY;
});

test("Swarmp names things in photos, for someone to confirm", async () => {
  const bytes = new Uint8Array(await sharp({ create: { width: 60, height: 40, channels: 3, background: "#888" } }).jpeg().toBuffer());
  const file = await saveFile(by.agencyId, { name: "plate.jpg", bytes, userId: by.id, source: "property", propertyId });
  assert.ok(file.ok);
  script = [[{ name: "record_asset", input: { photo: 1, name: "Water heater", category: "system", serial: "WH-1" } }, { name: "record_asset", input: { photo: 4, name: "Ghost", category: "other" } }]];
  assert.deepEqual(await nameFromPhotos(by, propertyId, [file.file.id], "Loft"), { ok: true, found: 1 });
  assert.ok(asked.includes("Record what these show") || asked.includes("tool_result"));
  assert.equal((await nameFromPhotos(other, propertyId, [file.file.id], "")).ok, false);
  const a = await prisma.asset.findFirstOrThrow({ where: { propertyId, name: "Water heater" } });
  assert.deepEqual([a.status, a.room, a.serial, a.fixed, a.photoFileId], ["SUGGESTED", "Loft", "WH-1", true, file.file.id]);
  assert.equal((await deleteFile(by.agencyId, file.file.id)).ok, false, "still in use");
  assert.equal((await confirmAssets(other, propertyId)).ok, false);
  assert.ok((await confirmAssets(by, propertyId)).ok);
  assert.equal((await get(a.id)).status, "HERE");
  delete process.env.ANTHROPIC_API_KEY;
});

const walkthrough = async (kind: string, items: { name: string; room: string; condition?: string; pricePence?: number }[], days = 0) => {
  const w = await prisma.walkthrough.create({ data: { agencyId: by.agencyId, propertyId, kind, byName: "Ada Bell", createdAt: new Date(Date.now() + days * 86_400_000), rooms: { create: [...new Set(items.map((i) => i.room))].map((name, position) => ({ name, position, doneAt: new Date(), plan: newPlan() as never })) } }, include: { rooms: true } });
  for (const { room, ...i } of items) await prisma.walkthroughItem.create({ data: { ...i, walkthroughId: w.id, roomId: w.rooms.find((r) => r.name === room)!.id } });
  return w;
};
const lock = async (id: string) => {
  await prisma.walkthrough.update({ where: { id }, data: { status: "LOCKED", lockedAt: new Date() } });
  await prisma.walkthrough.update({ where: { id }, data: { seal: await sealOf(id) } });
};

test("walkthroughs feed Assets without doubling things up, and a locked one's seal still holds", async () => {
  const desk = await add("Desk", { category: "furniture", room: "Study" });
  const first = await walkthrough("move_in", [{ name: "Lamp", room: "Study" }, { name: "Lamp", room: "Study" }, { name: "Desk", room: "Study", condition: "Scratched", pricePence: 9000 }, { name: "Tenant's bike", room: "Hall" }], -100);
  const second = await walkthrough("move_out", [{ name: "Clock", room: "Hall" }, { name: "Desk", room: "Study" }]);
  const early = await walkthrough("assets", [{ name: "Clock", room: "Hall" }], -200);
  await lock(first.id);
  const all = await waiting(by.agencyId, propertyId);
  assert.equal(all.length, 7);
  assert.equal(all.filter((i) => i.like === desk).length, 2);
  const choices = Object.fromEntries(all.map((i) => [i.id, i.name.includes("bike") ? "skip" : (i.like ?? "new")]));
  assert.equal((await bringIn(other, propertyId, choices)).ok, false);
  const r = await bringIn(by, propertyId, choices);
  assert.ok(r.ok);
  assert.deepEqual([r.added, r.linked], [3, 3], "two lamps in one walkthrough are two; one clock in two is one");
  assert.equal((await waiting(by.agencyId, propertyId)).length, 0);
  assert.deepEqual([(await get(desk)).pricePence, (await get(desk)).condition], [9000, "Scratched"]);
  assert.ok((await checkSeal(by.agencyId, first.id))!.records, "linking isn't a change to the record");
  assert.equal((await bringIn(by, propertyId, choices)).ok, false, "once");
  // The walkthroughs go; the assets don't.
  await prisma.walkthrough.deleteMany({ where: { id: { in: [first.id, second.id, early.id] } } });
  assert.equal((await get(desk)).status, "HERE");
});

test("Assets feed a walkthrough: ticked off by a person, or recognised by Swarmp", async () => {
  const kettle = await add("Kettle", { room: "Kitchen", brand: "Boilco", price: "30", condition: "Good" });
  const w = await walkthrough("move_in", [{ name: "Rug", room: "Kitchen" }]);
  const roomId = w.rooms[0]!.id;
  assert.ok((await notSeenYet(by.agencyId, w.id)).some((a) => a.id === kettle));
  assert.equal((await seenHere(other, w.id, kettle, roomId)).ok, false);
  assert.ok((await seenHere(by, w.id, kettle, roomId)).ok);
  const item = await prisma.walkthroughItem.findFirstOrThrow({ where: { walkthroughId: w.id, assetId: kettle } });
  assert.deepEqual([item.brand, item.pricePence, item.condition], ["Boilco", 3000, ""], "its condition is for the check to say");
  assert.ok(!(await notSeenYet(by.agencyId, w.id)).some((a) => a.id === kettle));

  const toaster = await add("Toaster", { room: "Kitchen", brand: "Crisp", model: "T2" });
  const saved = await saveFile(by.agencyId, { name: "k.jpg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]), userId: by.id, source: "walkthrough", propertyId });
  assert.ok(saved.ok);
  await prisma.walkthroughPhoto.create({ data: { roomId, fileId: saved.file.id, shot: 0, width: 1, height: 1, sha256: "x", takenAt: new Date(), matchedAt: new Date() } });
  const known = (await notSeenYet(by.agencyId, w.id)).findIndex((a) => a.id === toaster) + 1;
  const at = { photo: 1, category: "appliance", left: 1, top: 1, right: 9, bottom: 9 };
  process.env.ANTHROPIC_API_KEY = "test";
  script = [[{ name: "record_item", input: { ...at, name: "Toaster", known } }, { name: "record_item", input: { ...at, name: "Another toaster", brand: "Burnt", known } }]];
  assert.deepEqual(await recogniseRoom(by.agencyId, roomId), { ok: true, found: 2 });
  delete process.env.ANTHROPIC_API_KEY;
  const named = await prisma.walkthroughItem.findMany({ where: { roomId, status: "SUGGESTED" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(named.map((i) => [i.name, i.model, i.assetId]).sort(), [["Another toaster", "", null], ["Toaster", "T2", toaster]]);
  await prisma.walkthrough.delete({ where: { id: w.id } });
});

test("recalls that may be for an asset go to Teamline until someone checks them", async () => {
  recallsAsked = [];
  const id = await add("White tumble dryer", { brand: "Hotbrand" });
  assert.deepEqual(recallsAsked, ['"Hotbrand"'], "only the make is sent");
  let a = await get(id);
  assert.deepEqual([(a.recalls as unknown as Recall[]).map((r) => r.url), a.recallOpen], [["https://www.gov.uk/product-safety-alerts-reports-recalls/hotbrand"], true]);
  const inbox = () => prisma.inboxItem.count({ where: { agencyId: by.agencyId, key: `recall:${id}`, doneAt: null } });
  assert.equal(await inbox(), 1);
  assert.ok((await clearRecall(by, id, (a.recalls as unknown as Recall[])[0]!.url)).ok);
  assert.equal(await inbox(), 0);
  assert.equal(await checkRecalls(by.agencyId, id), 0, "a checked one doesn't come back");
  a = await get(id);
  assert.equal(a.recallOpen, false);
  assert.equal((a.recalls as unknown as Recall[])[0]!.cleared, "Ada Bell");

  const before = new Date(Date.now() - 8 * 86_400_000);
  await prisma.asset.update({ where: { id }, data: { recallsAt: before, recalls: [] } });
  govDown = true;
  await tickRecalls();
  assert.equal((await get(id)).recallsAt!.getTime(), before.getTime(), "GOV.UK didn't answer, so it isn't marked as checked");
  govDown = false;
  await tickRecalls();
  assert.equal((await get(id)).recallOpen, true);
});

test("insurance, repairs, the Calendar, the schedule and Swarmp all read the same record", async () => {
  const due = addDays(londonDay(), 20);
  const id = await add("Combi boiler", { category: "system", serial: "S-9", serviceDueOn: due });
  assert.equal((await saveCover(by, propertyId, { contents: "lots" })).ok, false);
  assert.ok((await saveCover(by, propertyId, { insurer: "Example Mutual", contents: "1", renewsOn: due })).ok);
  const onDay = await calendarItems(by.agencyId, londonTime(due)!, londonTime(addDays(due, 1))!);
  assert.deepEqual(onDay.map((i) => i.title).sort(), ["Combi boiler: service due", "Insurance renews"]);
  assert.equal((await calendarItems(by.agencyId, londonTime(addDays(due, 1))!, londonTime(addDays(due, 2))!)).length, 0);

  const repair = { propertyId, title: "Boiler out", urgency: "URGENT", assetId: id };
  const r = await saveRepair(by, repair);
  assert.ok(r.ok);
  assert.equal((await prisma.repair.findUniqueOrThrow({ where: { id: r.id } })).assetId, id);
  const elsewhere = await prisma.property.create({ data: { agencyId: by.agencyId, market: "LET", address: "2 Far Road", postcode: "BS1 1AA", price: 1 } });
  assert.equal((await saveRepair(by, { ...repair, propertyId: elsewhere.id })).ok, false, "it isn't in that property");

  const pdf = await schedulePdf(by.agencyId, propertyId);
  assert.equal(Buffer.from(pdf!.bytes.slice(0, 5)).toString(), "%PDF-");
  assert.equal(await schedulePdf(other.agencyId, propertyId), null);

  const ctx = { agencyId: by.agencyId, user: by };
  const read = (await READS.assets!.run({ propertyId }, ctx)) as { insurance: { compared: string }; assets: { assetId: string }[] };
  assert.match(read.insurance.compared, /more here than the policy covers/);
  assert.ok(read.assets.some((a) => a.assetId === id));
  assert.deepEqual(await READS.assets!.run({ propertyId }, { agencyId: other.agencyId, user: other }), { error: "Not found" });
  assert.match(JSON.stringify(await READS.asset!.run({ assetId: id }, ctx)), /S-9.*Boiler out/);
  assert.ok((await runChange("add_assets", { propertyId, assets: [{ name: "Desk fan", category: "electronics", price: "25" }, { name: "Bad", category: "other", boughtOn: "2026-02-31" }] }, ctx)).message.startsWith("Added 1. Not added: Bad"));
  assert.ok((await runChange("update_asset", { assetId: id, condition: "Noisy" }, ctx)).ok);
  const a = await get(id);
  assert.deepEqual([a.condition, a.serial, a.fixed], ["Noisy", "S-9", true]);
  assert.equal((await runChange("asset_gone", { assetId: id, why: "x" }, { agencyId: other.agencyId, user: other })).ok, false);
  assert.match((await onScreen(by.agencyId, `/properties/${propertyId}/assets/${id}`))!, /Combi boiler \(assetId/);
  assert.match((await onScreen(by.agencyId, `/properties/${propertyId}`))!, /^the property/);
});

test("a receipt in Docs backs up a price, and can't be deleted from under it", async () => {
  const id = await add("Freezer");
  const f = await saveFile(by.agencyId, { name: "receipt.txt", bytes: new TextEncoder().encode("£200"), userId: by.id, source: "upload" });
  assert.ok(f.ok);
  assert.ok((await setAssetTypedPrice(by, id, { price: "200", receipt: fileHref(f.file.id) })).ok);
  assert.equal((await get(id)).priceSource, "receipt");
  assert.equal((await deleteFile(by.agencyId, f.file.id)).ok, false);
});
