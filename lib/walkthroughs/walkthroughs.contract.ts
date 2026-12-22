import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { diskWrite } from "@/lib/files/disk";
import { deleteFile, findFiles, receiveUpload } from "@/lib/files/store";

import { legalItems } from "@/lib/legals/store";
import { READS } from "@/lib/office";

import { claimPhoto, fingerprint, finishRoom, matchPhoto, startRoom, type Claim } from "./capture";
import { addChange, deleteChange, openComparison, pairsOf, saveChange, setPair, spotChanges, startComparison } from "./compare";
import { searchPrices } from "./prices";
import { compareRecords, recordsOf } from "./record";
import { recogniseRoom } from "./recognise";
import { planShots } from "./rules";
import { checkSeal } from "./seal";
import { askToSign, holds, signRecord, stopSigning, textToSign, toSign } from "./sign";
import { confirmItems, createWalkthrough, deleteRoom, deleteWalkthrough, lockWalkthrough, saveItem, saveShape, setFoundPrice, setTypedPrice, sharedTour, shareTour, type Person } from "./store";

// Walkthroughs against a real database, with photos on disk and stand-ins for
// the postcode lookup, the price search and the AI.

const dir = mkdtempSync(join(tmpdir(), "tenurage-walk-"));
const stamp = Date.now();
let user: Person;
let other: Person;
let propertyId = "";
let server: Server;
let aiAsked = "";

const sse = (events: { type: string }[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
/** Claude, naming a sofa and doubting the second photo, or finding what has changed, then finishing. */
function claude(second: boolean, comparing: boolean) {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const uses = second ? [] : comparing ? [
    { name: "record_change", input: { kind: "damaged", what: "Stain on the carpet", moveInPhoto: 1, moveInLeft: 100, moveInTop: 700, moveInRight: 300, moveInBottom: 900, moveOutPhoto: 2, moveOutLeft: 200, moveOutTop: 700, moveOutRight: 400, moveOutBottom: 900 } },
    { name: "record_change", input: { kind: "missing", what: "Lamp", moveInPhoto: 1 } },
    { name: "record_change", input: { kind: "missing", what: "Nothing shows it", moveInPhoto: 90 } },
  ] : [
    { name: "record_item", input: { photo: 1, name: "Grey sofa", category: "furniture", left: 100, top: 400, right: 700, bottom: 900 } },
    { name: "record_item", input: { photo: 99, name: "Not there", category: "furniture", left: 1, top: 1, right: 2, bottom: 2 } },
    { name: "doubt_photo", input: { photo: 2, why: "There's a screen's edge round it" } },
  ];
  return sse([
    { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "stand-in", content: [], stop_reason: null, stop_sequence: null, usage } },
    ...uses.flatMap((u, index) => [{ type: "content_block_start", index, content_block: { type: "tool_use", id: `t${index}`, name: u.name, input: {} } }, { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(u.input) } }, { type: "content_block_stop", index }]),
    ...(second ? [{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done" } }, { type: "content_block_stop", index: 0 }] : []),
    { type: "message_delta", delta: { stop_reason: second ? "end_turn" : "tool_use", stop_sequence: null }, usage },
    { type: "message_stop" },
  ] as { type: string }[]);
}

before(async () => {
  process.env.FILES_DIR = dir;
  for (const k of ["BLOB_READ_WRITE_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "AI_COMPATIBLE_URL", "AI_MODEL"]) delete process.env[k];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.url!.startsWith("/postcodes/")) return res.end(JSON.stringify({ result: { latitude: 51.4675, longitude: -2.599 } }));
      if (req.url!.startsWith("/search.json")) return res.end(JSON.stringify({ shopping_results: [{ title: "Sofa", source: "Argos", price: "£349.99", extracted_price: 349.99, product_link: "https://argos.example/1" }, { title: "US sofa", source: "X", price: "$20", extracted_price: 20, product_link: "https://x.example" }] }));
      aiAsked = raw;
      res.setHeader("Content-Type", "text/event-stream");
      res.end(claude(raw.includes("tool_result"), raw.includes("MOVE-OUT photo")));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { POSTCODES_URL: url, SERPAPI_URL: url, ANTHROPIC_BASE_URL: url });
  const make = async (slug: string) => {
    const a = await prisma.agency.create({ data: { name: slug, slug: `${slug}-${stamp}`, users: { create: { email: `${slug}-${stamp}@example.com`, passwordHash: "x", firstName: "Ada", lastName: "Bell" } }, properties: { create: { market: "LET", address: `1 ${slug} Road, Bristol`, postcode: "BS6 5QX", price: 1000 } } }, include: { users: true, properties: true } });
    return { user: a.users[0]!, propertyId: a.properties[0]!.id };
  };
  ({ user, propertyId } = await make("walk"));
  other = (await make("walk-other")).user;
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [user.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3, 4, 5]);
const claim = (roomId: string, shot: number, bytes: Uint8Array, at: { yaw: number; pitch: number }, more: Partial<Claim> = {}): Claim => ({ roomId, shot, yaw: at.yaw, pitch: at.pitch, roll: 0, width: 1200, height: 1600, size: bytes.length, sha256: fingerprint(bytes), takenAt: new Date(), camera: "back camera", lat: 51.4674, lng: -2.5991, accuracy: 10, ...more });
async function send(roomId: string, shot: number, at: { yaw: number; pitch: number }) {
  const bytes = jpeg(shot + 1);
  const c = await claimPhoto(user, claim(roomId, shot, bytes, at));
  assert.ok(c.ok, c.ok ? "" : c.error);
  assert.ok(await receiveUpload(user, c.upload.id, bytes));
  assert.ok((await matchPhoto(user, c.photoId)).ok);
  return c.photoId;
}
async function takeRoom(walkthroughId: string, name: string, roomId?: string) {
  const r = await startRoom(user, walkthroughId, { name, roomId });
  assert.ok(r.ok);
  const ids: string[] = [];
  for (const [i, s] of planShots(r.plan).entries()) ids.push(await send(r.roomId, i, s));
  assert.ok((await finishRoom(user, r.roomId, { fov: 64, photos: Object.fromEntries([...ids.map((id) => [id, [0, 0, 1] as [number, number, number]]), ["made-up", [0, 0, 1]]]) })).ok);
  return { roomId: r.roomId, ids };
}
const start = async (kind: string) => {
  const w = await createWalkthrough(user, { kind, propertyId });
  assert.ok(w.ok);
  return w.id;
};

test("only takes the photo it asked for, in order, and only if it's the one that was taken", async () => {
  assert.ok(!(await createWalkthrough(other, { kind: "tour", propertyId })).ok, "another agency's property");
  const id = await start("move_in");
  const w = await prisma.walkthrough.findUniqueOrThrow({ where: { id } });
  assert.equal(w.lat, 51.4675);
  const r = await startRoom(user, id, { name: "Kitchen" });
  assert.ok(r.ok);
  const shots = planShots(r.plan);
  const bytes = jpeg(1);
  const refused = async (c: Claim, who = user) => assert.equal((await claimPhoto(who, c)).ok, false);
  await refused(claim(r.roomId, 0, bytes, shots[0]!), other);
  await refused(claim(r.roomId, 1, bytes, shots[1]!));
  await refused(claim(r.roomId, 0, bytes, { yaw: 40, pitch: 0 }));
  await refused(claim(r.roomId, 0, bytes, shots[0]!, { camera: "OBS Virtual Camera" }));
  await refused(claim(r.roomId, 30, bytes, shots[0]!));

  // Something else sent in its place.
  const c = await claimPhoto(user, claim(r.roomId, 0, bytes, shots[0]!));
  assert.ok(c.ok);
  await receiveUpload(user, c.upload.id, jpeg(9));
  assert.equal((await matchPhoto(user, c.photoId)).ok, false);
  assert.equal(await prisma.walkthroughPhoto.count({ where: { roomId: r.roomId } }), 0);
  assert.equal(await prisma.file.count({ where: { id: c.upload.id } }), 0);

  // The connection drops before the photo gets there: it can be sent again.
  const lost = await claimPhoto(user, claim(r.roomId, 0, bytes, shots[0]!));
  assert.ok(lost.ok);
  await send(r.roomId, 0, shots[0]!);
  assert.equal(await prisma.file.count({ where: { id: lost.upload.id } }), 0);
  assert.equal(await prisma.walkthroughPhoto.count({ where: { roomId: r.roomId } }), 1);
  await refused(claim(r.roomId, 0, bytes, shots[0]!));
  assert.equal((await finishRoom(user, r.roomId, { fov: 64, photos: {} })).ok, false, "29 to go");
  assert.equal((await lockWalkthrough(user, id)).ok, false);

  await prisma.walkthroughRoom.update({ where: { id: r.roomId }, data: { startedAt: new Date(Date.now() - 3_600_000) } });
  await refused(claim(r.roomId, 1, bytes, shots[1]!));
});

test("a room can be taken again, and its photos stay out of Docs and can't be deleted there", async () => {
  const id = await start("assets");
  const first = await takeRoom(id, "Hall");
  assert.equal((await findFiles(user.agencyId)).length, 0);
  const [file] = await findFiles(user.agencyId, { source: "walkthrough", take: 1 });
  assert.equal((await deleteFile(user.agencyId, file!.id)).ok, false);
  const fit = (await prisma.walkthroughRoom.findUniqueOrThrow({ where: { id: first.roomId } })).fit as { photos: object };
  assert.equal(Object.keys(fit.photos).length, 30, "only its own photos");
  const bytes = jpeg(3);
  assert.equal((await claimPhoto(user, claim(first.roomId, 3, bytes, { yaw: 0, pitch: 0 }))).ok, false, "it's finished");
  const again = await takeRoom(id, "Hall", first.roomId);
  assert.equal(again.roomId, first.roomId);
  assert.equal(await prisma.walkthroughPhoto.count({ where: { id: { in: first.ids } } }), 0);
  assert.equal(await prisma.file.count({ where: { agencyId: user.agencyId, source: "walkthrough", name: { startsWith: "Hall" } } }), 30);
  assert.ok((await deleteRoom(user, first.roomId)).ok);
  assert.equal(await prisma.file.count({ where: { agencyId: user.agencyId, name: { startsWith: "Hall" } } }), 0);
});

test("names what's there, prices it, locks it, and can tell if it's touched", async () => {
  const id = await start("tour");
  const { roomId, ids } = await takeRoom(id, "Lounge");
  assert.equal((await recogniseRoom(user.agencyId, roomId)).ok, false, "no AI yet");
  process.env.ANTHROPIC_API_KEY = "test";
  assert.deepEqual(await recogniseRoom(user.agencyId, roomId), { ok: true, found: 1 });
  assert.deepEqual(await recogniseRoom(user.agencyId, roomId), { ok: true, found: 1 });
  delete process.env.ANTHROPIC_API_KEY;
  assert.ok(aiAsked.includes("base64"));
  const items = await prisma.walkthroughItem.findMany({ where: { roomId } });
  assert.equal(items.length, 1, "looking again replaces what nobody confirmed");
  assert.deepEqual([items[0]!.status, items[0]!.photoId, items[0]!.box], ["SUGGESTED", ids[0], [100, 400, 600, 500]]);
  assert.equal(await prisma.walkthroughPhoto.count({ where: { roomId, doubt: { not: null } } }), 1);

  const itemId = items[0]!.id;
  assert.equal((await lockWalkthrough(user, id)).ok, false, "nobody has confirmed it");
  assert.equal((await confirmItems(other, id)).ok, false);
  assert.ok((await confirmItems(user, id)).ok);
  assert.equal((await searchPrices("sofa")).ok, false, "no key");
  process.env.SERPAPI_KEY = "test";
  const found = await searchPrices("sofa");
  delete process.env.SERPAPI_KEY;
  assert.ok(found.ok && found.prices.length === 1, "pounds only");
  assert.ok((await setTypedPrice(user, itemId, { price: "£1,200", receipt: "" })).ok);
  assert.equal((await prisma.walkthroughItem.findUniqueOrThrow({ where: { id: itemId } })).priceSource, "typed");
  assert.equal((await setFoundPrice(other, itemId, found.prices[0]!)).ok, false);
  assert.ok((await setFoundPrice(user, itemId, found.prices[0]!)).ok);

  const box: [number, number][] = [[2, 2], [2, -2], [-2, -2], [-2, 2]];
  assert.equal((await saveShape(user, roomId, { corners: box.slice(0, 2), cameraHeight: 1.4, ceiling: 2.4, doors: [] })).ok, false);
  assert.ok((await saveShape(user, roomId, { corners: box, cameraHeight: 1.4, ceiling: 2.4, doors: [{ yaw: 0, to: "nowhere" }] })).ok);
  assert.equal((await shareTour(user, id, true)).ok, false, "not locked");

  assert.ok((await lockWalkthrough(user, id)).ok);
  assert.deepEqual(await checkSeal(user.agencyId, id), { ok: true, photos: 0, records: true });
  assert.equal(await checkSeal(other.agencyId, id), null);
  for (const r of [saveItem(user, id, { roomId, name: "Late" }), setTypedPrice(user, itemId, { price: "5", receipt: "" }), saveShape(user, roomId, { corners: box, cameraHeight: 1.5, ceiling: 2.4, doors: [] }), deleteRoom(user, roomId), startRoom(user, id, { name: "Late" }), lockWalkthrough(user, id)]) assert.equal((await r).ok, false);

  // Changed behind Tenurage's back: in the database, or in storage.
  await prisma.walkthroughItem.update({ where: { id: itemId }, data: { pricePence: 1 } });
  assert.deepEqual(await checkSeal(user.agencyId, id), { ok: false, photos: 0, records: false });
  await prisma.walkthroughItem.update({ where: { id: itemId }, data: { pricePence: 34999 } });
  assert.ok((await checkSeal(user.agencyId, id))!.ok);
  const file = await prisma.file.findFirstOrThrow({ where: { agencyId: user.agencyId, source: "walkthrough", name: "Lounge 5.jpg" } });
  await diskWrite(file.path, jpeg(77));
  assert.deepEqual(await checkSeal(user.agencyId, id), { ok: false, photos: 1, records: true });

  assert.ok((await shareTour(user, id, true)).ok);
  const { shareToken } = await prisma.walkthrough.findUniqueOrThrow({ where: { id } });
  assert.equal((await sharedTour(shareToken!))?.rooms[0]?.photos.length, 30);
  assert.ok((await shareTour(user, id, false)).ok);
  assert.equal(await sharedTour(shareToken!), null);
  assert.equal(await sharedTour(""), null);

  assert.equal((await deleteWalkthrough({ ...user, role: "NEGOTIATOR" }, id)).ok, false, "only an admin");
  assert.ok((await deleteWalkthrough({ ...user, role: "ADMIN" }, id)).ok);
  assert.equal(await prisma.file.count({ where: { id: file.id } }), 0);
});

test("a move-in check can't be shared", async () => {
  const id = await start("move_in");
  await takeRoom(id, "Bedroom 1");
  assert.ok((await lockWalkthrough(user, id)).ok);
  assert.equal((await shareTour(user, id, true)).ok, false);
});

const locked = async (kind: string, names: string[]) => {
  const id = await start(kind);
  const rooms: { roomId: string; ids: string[] }[] = [];
  for (const n of names) rooms.push(await takeRoom(id, n));
  return { id, rooms };
};

test("each tenant signs a locked move-in check once, and it shows in Legals", async () => {
  const tenancy = await prisma.tenancy.create({ data: { agencyId: user.agencyId, propertyId, tenants: "Grace Lin and Owen Price", phone: "+447700900203", rent: 1000, startOn: new Date(), termsOn: new Date(), rightToRentOn: new Date(), depositPence: 0 } });
  const { id, rooms } = await locked("move_in", ["Lounge"]);
  assert.ok((await saveItem(user, id, { roomId: rooms[0]!.roomId, name: "Lamp", photoId: rooms[0]!.ids[0]! })).ok);
  assert.equal((await askToSign(user, id, { tenancyId: tenancy.id })).ok, false, "not locked");
  assert.ok((await lockWalkthrough(user, id)).ok);
  assert.equal((await askToSign(other, id, { tenancyId: tenancy.id })).ok, false);
  assert.ok((await askToSign(user, id, { tenancyId: tenancy.id })).ok);
  assert.equal((await askToSign(user, id, { tenancyId: tenancy.id })).ok, false, "asked already");
  assert.ok((await askToSign(user, id, { name: "Sam Guest", phone: "07700 900321" })).ok);
  const [grace, owen, sam] = await prisma.walkthroughSignOff.findMany({ where: { walkthroughId: id }, orderBy: { name: "asc" } });
  assert.deepEqual([grace!.name, grace!.phone, grace!.tenancyId, sam!.phone, sam!.tenancyId], ["Grace Lin", null, tenancy.id, "+447700900321", null]);
  const texted = await textToSign(user, grace!.id, "07700 900203");
  assert.ok(!texted.ok && /copy the link/.test(texted.error), "texting isn't set up here");
  assert.deepEqual((await legalItems(user.agencyId)).filter((i) => i.label === "Move-in record").map((i) => i.status.label), ["2 haven't signed"]);

  const sign = (token: string, signedName: string) => signRecord(token, { signedName, notes: [{ room: "Lounge", text: " Scuff by the door " }, { room: "Attic", text: "Damp" }, { room: null, text: "  " }], browser: "Test" });
  assert.equal((await sign("x".repeat(24), "Grace Lin")).ok, false);
  assert.equal((await sign(grace!.token!, "Grace")).ok, false, "a full name");
  assert.ok((await sign(grace!.token!, "Grace  Lin")).ok);
  assert.equal((await sign(grace!.token!, "Grace Lin")).ok, false, "only once");
  const signed = await prisma.walkthroughSignOff.findUniqueOrThrow({ where: { id: grace!.id } });
  const { seal } = await prisma.walkthrough.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([signed.signedName, signed.notes, signed.seal], ["Grace Lin", [{ room: "Lounge", text: "Scuff by the door" }, { room: null, text: "Damp" }], seal]);
  assert.ok(holds(signed, seal));
  assert.ok(!holds({ ...signed, notes: [] }, seal), "her comments were taken out");
  assert.ok(!holds(signed, "another"), "the record changed");
  assert.ok((await checkSeal(user.agencyId, id))!.ok, "signing doesn't touch the record");

  assert.ok((await stopSigning(user, sam!.id)).ok);
  assert.equal(await toSign(sam!.token!), null);
  assert.ok((await stopSigning(user, grace!.id)).ok);
  assert.equal(await toSign(grace!.token!), null, "her link is off");
  assert.ok((await prisma.walkthroughSignOff.findUniqueOrThrow({ where: { id: grace!.id } })).signedAt, "but her signature stays");
  assert.equal((await stopSigning(other, owen!.id)).ok, false);
  assert.deepEqual((await recordsOf(tenancy)).filter((w) => w.id === id).length, 1);
  const told = (await READS.tenancy!.run({ tenancyId: tenancy.id }, { agencyId: user.agencyId, user })) as { moveInRecords: { walkthroughId: string; tenants: { name: string; signedOn: string | null }[] }[] };
  assert.deepEqual(told.moveInRecords.find((r) => r.walkthroughId === id)?.tenants.map((t) => [t.name, !!t.signedOn]), [["Grace Lin", true], ["Owen Price", false]]);
});

test("sets move-out beside move-in, and only counts changes a person agrees with", async () => {
  const early = await locked("move_out", ["Lounge"]);
  assert.equal((await startComparison(user, early.id)).ok, false, "not locked");
  const into = await prisma.walkthrough.findFirstOrThrow({ where: { propertyId, kind: "move_in", status: "LOCKED" }, orderBy: { createdAt: "desc" }, include: { rooms: true } });
  const out = await locked("move_out", ["lounge ", "Shed"]);
  assert.ok((await lockWalkthrough(user, out.id)).ok);
  const [a, b] = await Promise.all([startComparison(user, out.id), startComparison(user, out.id)]);
  assert.ok(a.ok && b.ok && a.id === b.id, "one comparison, however many times it's asked for");
  const id = a.id;
  assert.equal(await openComparison(other.agencyId, id), null);
  const [lounge, shed] = pairsOf((await openComparison(user.agencyId, id))!);
  assert.deepEqual([lounge!.before, shed!.before], [into.rooms[0]!.id, null]);

  await Promise.all([setPair(user, id, { ...lounge!, turn: 200, by: "auto" }), setPair(user, id, { ...shed!, before: into.rooms[0]!.id, by: "person" })]);
  const pairs = pairsOf((await openComparison(user.agencyId, id))!);
  assert.deepEqual(pairs.map((p) => [p.turn, p.by]), [[-160, "auto"], [null, "person"]], "neither undid the other");
  await setPair(user, id, { ...pairs[1]!, turn: 5, by: "auto" });
  assert.equal(pairsOf((await openComparison(user.agencyId, id))!)[1]!.turn, null, "a guess doesn't overrule a person");
  assert.equal((await setPair(user, id, { ...lounge!, before: shed!.after, by: "person" })).ok, false);
  await setPair(user, id, { ...shed!, by: "person" });

  assert.equal((await spotChanges(user.agencyId, id, lounge!.after)).ok, false, "no AI yet");
  process.env.ANTHROPIC_API_KEY = "test";
  assert.equal((await spotChanges(other.agencyId, id, lounge!.after)).ok, false);
  assert.equal((await spotChanges(user.agencyId, id, shed!.after)).ok, false, "nothing to compare it with");
  await spotChanges(user.agencyId, id, lounge!.after);
  assert.deepEqual(await spotChanges(user.agencyId, id, lounge!.after), { ok: true, found: 2 });
  delete process.env.ANTHROPIC_API_KEY;
  assert.ok(aiAsked.includes("MOVE-IN photo 1") && aiAsked.includes("Listed at move-in: Lamp"));
  const [stain, lamp] = (await openComparison(user.agencyId, id))!.changes;
  assert.deepEqual([stain!.what, stain!.status, stain!.beforeBox, stain!.afterBox, lamp!.afterPhotoId], ["Stain on the carpet", "SUGGESTED", [100, 700, 200, 200], [200, 700, 200, 200], null]);

  assert.equal((await saveChange(other, stain!.id, { kind: "damaged", what: "x" })).ok, false);
  assert.ok((await saveChange(user, stain!.id, { kind: "damaged", what: "Stain by the window" })).ok);
  assert.ok((await addChange(user, id, { roomId: shed!.after, kind: "added", what: "Old bike", afterPhotoId: "not-a-photo", afterBox: [1, 1, 2, 2] })).ok);
  const r = (await READS.compare_walkthroughs!.run({ propertyId }, { agencyId: user.agencyId, user })) as Awaited<ReturnType<typeof compareRecords>>;
  assert.ok(!("error" in r));
  const file = (await prisma.walkthroughPhoto.findUniqueOrThrow({ where: { id: stain!.beforePhotoId! } })).fileId;
  assert.deepEqual(r.rooms.map((x) => [x.room.trim(), x.changes.map((c) => c.what), x.unconfirmed]), [["lounge", ["Stain by the window"], 1], ["Shed", ["Old bike"], 0]]);
  assert.equal(r.rooms[0]!.changes[0]!.atMoveIn!.photoFileId, file);
  assert.equal(r.rooms[1]!.changes[0]!.atMoveOut, null, "not one of the room's photos");
  assert.deepEqual(r.rooms[0]!.items.map((i) => [i.name, !!i.atMoveIn, i.atMoveOut]), [["Lamp", true, null]]);
  assert.deepEqual([r.moveIn!.seal!.stillMatches, r.moveOut!.seal!.stillMatches], [true, true]);
  assert.deepEqual(r.signedMoveIn.map((s) => [s.tenant, s.stillMatches]), [["Grace Lin", true], ["Owen Price", null]]);
  assert.ok("error" in (await compareRecords(other.agencyId, propertyId)));

  assert.ok((await deleteChange(user, lamp!.id)).ok);
  assert.ok((await deleteWalkthrough({ ...user, role: "ADMIN" }, out.id)).ok);
  assert.equal(await prisma.walkthroughComparison.count({ where: { id } }), 0);
  const alone = await compareRecords(user.agencyId, propertyId);
  assert.ok(!("error" in alone));
  assert.deepEqual([!!alone.moveIn, !!alone.moveOut, alone.rooms[0]!.photoFileIds.moveIn.length], [true, false, 4]);
});
