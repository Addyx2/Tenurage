import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";

import { library } from "./library";
import { cancelUpload, deleteFile, fileInfo, findFiles, finishUpload, readFile, receiveUpload, saveFile, serveFile, startUpload } from "./store";
import { fileHref, fileSrc } from "./types";

// Files against a real database, with the bytes on disk: only ever seen by
// their own agency, and in Docs once they've arrived.

const dir = mkdtempSync(join(tmpdir(), "tenurage-files-"));
const stamp = Date.now();
let user = { id: "", agencyId: "" };
let other = { id: "", agencyId: "" };
let propertyId = "";

before(async () => {
  process.env.FILES_DIR = dir;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const make = async (slug: string) => {
    const a = await prisma.agency.create({ data: { name: slug, slug: `${slug}-${stamp}`, users: { create: { email: `${slug}-${stamp}@example.com`, passwordHash: "x", firstName: "A", lastName: "B" } }, properties: { create: { market: "LET", address: `1 ${slug} Road, Bristol`, postcode: "BS6 5QX", price: 1000 } } }, include: { users: true, properties: true } });
    return { user: { id: a.users[0]!.id, agencyId: a.id }, propertyId: a.properties[0]!.id };
  };
  const one = await make("files");
  ({ user, propertyId } = one);
  other = (await make("files-other")).user;
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [user.agencyId, other.agencyId] } } });
  await prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const bytes = new TextEncoder().encode("hello docs");

test("Swarmp saves a file, and only its agency can find, read or delete it", async () => {
  const r = await saveFile(user.agencyId, { name: "Rent letter", type: "text/plain", bytes, userId: null, source: "swarmp", propertyId });
  assert.ok(r.ok);
  assert.equal(r.file.name, "Rent letter.txt");
  assert.deepEqual(Buffer.from((await readFile(user.agencyId, r.file.id))!.bytes), Buffer.from(bytes));
  assert.equal((await findFiles(user.agencyId, { query: "rent", kind: "document", propertyId })).length, 1);

  assert.equal(await fileInfo(other.agencyId, r.file.id), null);
  assert.equal(await readFile(other.agencyId, r.file.id), null);
  assert.equal((await findFiles(other.agencyId)).length, 0);
  assert.equal((await serveFile(other.agencyId, r.file.id, { download: false, range: null })).status, 404);
  assert.equal((await deleteFile(other.agencyId, r.file.id)).ok, false);
  assert.ok(!(await saveFile(other.agencyId, { name: "a.txt", bytes, userId: null, source: "swarmp", propertyId })).ok, "another agency's property");
});

test("an upload shows once all of it has arrived", async () => {
  const start = () => startUpload(user.agencyId, { name: "tour.mp4", size: bytes.length, userId: user.id, source: "property", propertyId });
  const s = await start();
  assert.ok(s.ok);
  assert.equal(await fileInfo(user.agencyId, s.id), null);
  assert.equal((await finishUpload(user, s.id)).ok, false, "nothing sent yet");
  assert.equal(await receiveUpload(other, s.id, bytes), false, "someone else's upload");
  assert.equal(await receiveUpload(user, s.id, bytes.slice(0, 4)), true);
  assert.equal((await finishUpload(user, s.id)).ok, false, "only part of it");
  assert.equal(await receiveUpload(user, s.id, bytes), true);
  assert.ok((await finishUpload(user, s.id)).ok);
  assert.equal(await receiveUpload(user, s.id, bytes), false, "finished files don't change");

  const part = await serveFile(user.agencyId, s.id, { download: false, range: "bytes=6-" });
  assert.deepEqual([part.status, await part.text()], [206, "docs"]);

  const dropped = await start();
  assert.ok(dropped.ok);
  await cancelUpload(user, dropped.id);
  assert.equal(await prisma.file.count({ where: { id: dropped.id } }), 0);
});

test("a file in use can't be deleted", async () => {
  const r = await saveFile(user.agencyId, { name: "front.jpg", bytes, userId: user.id, source: "property", propertyId });
  assert.ok(r.ok);
  await prisma.property.update({ where: { id: propertyId }, data: { photos: [fileSrc(r.file.id)] } });
  assert.equal((await deleteFile(user.agencyId, r.file.id)).ok, false);
  await prisma.property.update({ where: { id: propertyId }, data: { photos: [] } });
  const record = await prisma.complianceRecord.create({ data: { agencyId: user.agencyId, propertyId, kind: "gas", link: fileHref(r.file.id) } });
  assert.equal((await deleteFile(user.agencyId, r.file.id)).ok, false);
  await prisma.complianceRecord.delete({ where: { id: record.id } });
  assert.equal((await deleteFile(user.agencyId, r.file.id)).ok, true);
  assert.equal(await readFile(user.agencyId, r.file.id), null);
});

test("Docs lists written documents, files and linked tours together", async () => {
  await prisma.document.create({ data: { agencyId: user.agencyId, propertyId, kind: "letter", title: "To the landlord", body: "Six viewings this week" } });
  await prisma.property.update({ where: { id: propertyId }, data: { videoUrl: "https://cdn.example.com/tour.mp4" } });
  const kinds = async (by: Parameters<typeof library>[1]) => (await library(user.agencyId, by)).items.map((i) => i.kind).sort();
  assert.deepEqual(await kinds({}), ["document", "video", "video", "written"]);
  assert.deepEqual(await kinds({ show: "video" }), ["video", "video"]);
  assert.deepEqual(await kinds({ query: "six viewings" }), ["written"]);
  assert.deepEqual([(await library(user.agencyId, { take: 2 })).items.length, (await library(user.agencyId, { take: 2 })).more], [2, true]);
  assert.deepEqual((await library(other.agencyId, {})).items, []);
});

test("stops before storage is full", async () => {
  process.env.FILES_LIMIT_GB = "0.000000001";
  const r = await saveFile(user.agencyId, { name: "a.txt", bytes, userId: user.id, source: "upload" });
  delete process.env.FILES_LIMIT_GB;
  assert.ok(!r.ok && /full/.test(r.error));
});
