import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

import { prisma } from "@/lib/db";
import { readFile, saveFile } from "@/lib/files/store";
import { CHANGES, changesFor, READS, REPORT_TOOL, runChange, type OfficeCtx } from "@/lib/office";

import { allSkills, removeSkill, saveSkill, skillsForAi, skillsOn, turnSkill } from "./store";

// An agency's skills against a real database: ready-made ones, its own, who
// may change them, that nobody sees another agency's, and the report they make.

let admin: OfficeCtx;
let negotiator: OfficeCtx;
let outsider: OfficeCtx;
const dir = mkdtempSync(join(tmpdir(), "skills-"));
const mine = { name: "Chase a reference", about: "When a reference is late.", steps: "1. Find out who's late.\n2. Write to them.", pages: ["applicants", "nonsense"] };

before(async () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  process.env.FILES_DIR = dir;
  const person = async (agencyId: string, role: "ADMIN" | "NEGOTIATOR"): Promise<OfficeCtx> => {
    const u = await prisma.user.create({ data: { agencyId, email: `${role}-${agencyId}@skills.test`, passwordHash: "x", firstName: "Sam", lastName: "Test", role } });
    return { agencyId, user: { id: u.id, email: u.email, agencyId, firstName: "Sam", lastName: "Test", role } };
  };
  const [a, b] = await Promise.all(["a", "b"].map((x) => prisma.agency.create({ data: { name: `Skills ${x}`, slug: `skills-${x}-${Date.now()}`, plan: "mega" } })));
  admin = await person(a!.id, "ADMIN");
  negotiator = await person(a!.id, "NEGOTIATOR");
  outsider = await person(b!.id, "ADMIN");
});
after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [admin.agencyId, outsider.agencyId] } } });
  await prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const use = (skill: string, by = admin) => READS.use_skill!.run({ skill }, by) as Promise<{ key?: string; steps?: string; error?: string }>;

test("an agency's own skill is used by its people, by key or name, and by nobody else", async () => {
  const r = await saveSkill(admin.user, mine);
  assert.ok(r.ok);
  assert.equal((await use("chase A reference", negotiator)).steps, mine.steps);
  assert.equal((await use(r.id, negotiator)).key, r.id);
  assert.match(await skillsForAi(admin.agencyId), /Chase a reference\. When a reference is late\./);
  assert.ok((await use(r.id, outsider)).error);
  assert.ok(!(await skillsForAi(outsider.agencyId)).includes("Chase a reference"));
  assert.equal((await saveSkill(outsider.user, { ...mine, key: r.id })).ok, false);
  assert.equal((await removeSkill(outsider.user, r.id)).ok, false);
  assert.deepEqual((await allSkills(admin.agencyId)).find((s) => s.key === r.id)?.pages, ["applicants"]);
  assert.equal((await saveSkill(admin.user, { ...mine, name: "CHASE a reference" })).ok, false, "two with one name");
});

test("a ready-made skill can be changed, turned off and put back, for one agency only", async () => {
  const get = async (by = admin) => (await allSkills(by.agencyId)).find((s) => s.key === "landlord-update")!;
  const asItCame = (await get()).steps;
  assert.ok((await turnSkill(admin.user, "landlord-update", false)).ok);
  assert.deepEqual([(await get()).on, (await get()).changed, (await get()).steps], [false, false, asItCame]);
  assert.ok((await use("landlord-update")).error);
  assert.ok((await saveSkill(admin.user, { ...(await get()), steps: "Ring them." })).ok);
  assert.ok((await turnSkill(admin.user, "landlord-update", true)).ok);
  assert.equal((await use("landlord-update")).steps, "Ring them.");
  assert.equal((await get(outsider)).steps, asItCame);
  assert.ok((await removeSkill(admin.user, "landlord-update")).ok);
  assert.deepEqual([(await get()).changed, (await get()).steps], [false, asItCame]);
});

test("Swarmp can write a skill with an admin, who sees all of it first", async () => {
  const input = { name: "Key handover", about: "On the day.", steps: "1. Check ID." };
  assert.ok(!("save_skill" in changesFor(negotiator.user)));
  assert.equal((await runChange("save_skill", input, negotiator)).ok, false);
  assert.match((await CHANGES.save_skill!.describe(input, admin))!, /for everyone in the agency:\n\nKey handover\nOn the day\.\n\n1\. Check ID\./);
  const r = await runChange("save_skill", { ...input, pages: ["legals"] }, admin);
  assert.ok(r.ok, r.message);
  assert.ok((await runChange("save_skill", { ...input, key: r.id, steps: "1. Check ID twice." }, admin)).ok);
  const s = (await skillsOn(admin.agencyId)).find((x) => x.key === r.id)!;
  assert.deepEqual([s.steps, s.pages], ["1. Check ID twice.", ["legals"]], "pages it wasn't given stay");
  assert.equal(await CHANGES.save_skill!.describe({ ...input, key: "nope" }, admin), null);
});

test("a report is saved in Docs with its photos, and never with someone else's or a missing one", async () => {
  const bytes = new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: "#789" } }).jpeg().toBuffer());
  const photo = async (by: OfficeCtx) => {
    const r = await saveFile(by.agencyId, { name: "hall.jpg", bytes, userId: by.user.id, source: "upload" });
    assert.ok(r.ok);
    return r.file.id;
  };
  const report = (fileId: string) => REPORT_TOOL.run(REPORT_TOOL.input.zod.parse({ title: "Deposit report: 14/16 Hall", sections: [{ heading: "Hall", text: "Marked.", table: { columns: ["What", "Claimed"], rows: [["Wall", "£40.00"]], total: true }, photos: [{ fileId, caption: "Hall wall, end" }] }] }), negotiator) as Promise<{ fileId?: string; saved?: string; error?: string }>;
  const made = await report(await photo(admin));
  assert.equal(made.saved, "Deposit report - 14-16 Hall.pdf");
  const file = await readFile(admin.agencyId, made.fileId!);
  assert.deepEqual([file?.file.kind, Buffer.from(file!.bytes.slice(0, 5)).toString()], ["pdf", "%PDF-"]);
  assert.match((await report(await photo(outsider))).error!, /aren't photos/);
  assert.equal(REPORT_TOOL.input.zod.safeParse({ title: "x", sections: [] }).success, false);
});
