import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { inboundToLinkbot } from "@/lib/linkbot/inbound";
import { provisionNumber } from "@/lib/linkbot/number";
import { startCampaign } from "@/lib/linkbot/campaign";
import { smsSender, textApplicant } from "@/lib/linkbot/sms";
import { linkBank } from "@/lib/payments/bank";
import { manage, startPaying, tellCharging, useVoucher } from "@/lib/plans/billing";
import { choosePlan, payFor } from "@/lib/plans/change";
import { owing, remindPayPal, saidPaid, usePayPalVoucher } from "@/lib/plans/paypal";
import { creditsUsed, full, locked, spend, standing } from "@/lib/plans/usage";
import { callPerson } from "@/lib/push/push";
import { resetToken, userForResetToken } from "@/lib/reset";
import { addMember } from "@/lib/team";

import { openDemo, restartDemo } from "./index";
import { DEMO_NUMBER } from "./is";

// The demo fills itself, belongs to one person, keeps apart from their real
// agency, and nothing it does leaves Tenurage: any request out fails the test.

let agencyId = "";
let owner: Awaited<ReturnType<typeof prisma.user.create>>;
const out: string[] = [];
const realFetch = globalThis.fetch;
const work: Promise<unknown>[] = [];
const later = (job: () => Promise<unknown>) => void work.push(job());
const demoOf = () => prisma.agency.findUniqueOrThrow({ where: { demoForId: owner.id }, include: { linkbot: true, users: true } });

before(async () => {
  globalThis.fetch = async (input) => {
    out.push(String(input instanceof Request ? input.url : input));
    throw new Error("nothing should be sent");
  };
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "ACreal", TWILIO_AUTH_TOKEN: "real", TWILIO_FROM: "+447700900999" });
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"]) delete process.env[k];
  const n = Date.now();
  agencyId = (await prisma.agency.create({ data: { name: "Real Lettings", slug: `real-${n}` } })).id;
  owner = await prisma.user.create({ data: { agencyId, email: `real-${n}@example.com`, firstName: "Nia", lastName: "Cole", role: "ADMIN", passwordHash: "x", sessionVersion: 3 } });
  await openDemo(owner);
});

after(async () => {
  globalThis.fetch = realFetch;
  await prisma.agency.delete({ where: { id: agencyId } });
  assert.equal(await prisma.agency.count({ where: { slug: `demo-${owner.id}` } }), 0, "a closed agency takes its demos with it");
  await prisma.$disconnect();
});

test("it's full, opens again as it was, and leaves the real agency empty", async () => {
  const demo = await demoOf();
  assert.equal((await openDemo(owner)).id, (await openDemo(owner)).id);
  assert.equal((await demoOf()).id, demo.id);
  assert.ok((await prisma.property.count({ where: { agencyId: demo.id } })) > 4);
  assert.deepEqual([await prisma.property.count({ where: { agencyId } }), await prisma.applicant.count({ where: { agencyId } }), await prisma.user.count({ where: { agencyId } })], [0, 0, 1]);
  assert.ok(demo.users.every((u) => u.email.endsWith("@demo.invalid")));
});

test("filling viewings, texting back and booking all work, and nothing is sent", async () => {
  const demo = await demoOf();
  assert.equal((await smsSender(demo.id))?.from, DEMO_NUMBER);
  const home = await prisma.property.findFirstOrThrow({ where: { agencyId: demo.id, address: { startsWith: "14 Cotham" } } });
  const r = await startCampaign(demo.id, home.id, null);
  assert.ok(r.ok, r.ok ? "" : r.error);
  // Outside texting hours it waits for the morning.
  if (r.startsAt === null) {
    const invite = await prisma.smsMessage.findFirstOrThrow({ where: { agencyId: demo.id, code: { not: null } }, orderBy: { createdAt: "desc" } });
    assert.match((await inboundToLinkbot(demo.linkbot!.id, invite.phone, `YES ${invite.code}`, null, later))!, /^Booked:/);
    const kept = await prisma.smsMessage.findFirstOrThrow({ where: { agencyId: demo.id, phone: invite.phone }, orderBy: { createdAt: "desc" } });
    assert.match(kept.body, /^Booked:/, "what it answered is in the conversation");
  }
  const jo = await prisma.applicant.findFirstOrThrow({ where: { agencyId: demo.id, firstName: "Jordan" } });
  assert.ok((await textApplicant(demo.id, jo.id, "Are you free on Friday?")).sent);
  await inboundToLinkbot(demo.linkbot!.id, jo.phone!, "Is there parking?", null, later);
  await Promise.all(work);
  assert.deepEqual(out, []);
});

test("it can't ring, email, buy a number, link a bank, change plan or let anyone in", async () => {
  const demo = await demoOf();
  const you = demo.users.find((u) => u.role === "ADMIN")!;
  assert.equal((await callPerson(demo.id, { key: `user-${you.id}`, kind: "team", id: you.id, name: "Nia Cole", first: "Nia", phone: "+447700900001", role: "" } as Parameters<typeof callPerson>[1], "Hello")).ok, false);
  assert.equal((await sendEmail({ to: you.email, subject: "Hello", text: "Hello" })).delivered, false);
  await prisma.linkbot.update({ where: { id: demo.linkbot!.id }, data: { number: null, numberStatus: "failed" } });
  assert.deepEqual(await provisionNumber(demo.linkbot!.id), { ok: true, number: DEMO_NUMBER });
  assert.equal((await linkBank(demo.id, you.id, "any")).ok, false);
  assert.equal((await choosePlan(you, "solo")).ok, false);
  assert.equal((await addMember(you, { firstName: "Real", lastName: "Person", email: "real.person@example.com", role: "ADMIN" })).ok, false);
  assert.equal(await userForResetToken(resetToken(you, 1)), null);
  assert.deepEqual(out, []);
});

test("its AI is paid for by the real agency, and its texts by nobody", async () => {
  const demo = await demoOf();
  await spend(demo.id, "swarmp", 0.1);
  await spend(demo.id, "texts", 0.1);
  assert.deepEqual((await creditsUsed(agencyId)).by.map((b) => b.on), ["swarmp"]);
  assert.equal((await creditsUsed(demo.id)).used, 0);
});

test("once charging starts, it still works and never pays", async () => {
  const demo = await demoOf();
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", CHARGE_AGENCIES: "2026-12-01" });
  try {
    await prisma.agency.update({ where: { id: demo.id }, data: { createdAt: new Date("2026-11-01T12:00:00Z") } });
    assert.equal(standing(await demoOf()), "paid");
    assert.deepEqual([await locked(demo.id, "skills"), await full(demo.id, "properties")], [null, null]);
    const by = { ...demo.users[0]!, agencyId: demo.id };
    for (const r of [await choosePlan(by, "solo"), await payFor(by), await startPaying(by, "solo"), await manage(by), await useVoucher(by, "PILOT")]) assert.equal(r.ok, false);
    await tellCharging();
    const after = await demoOf();
    assert.deepEqual([after.freeUntil, after.stripeCustomerId], [null, null]);
  } finally {
    for (const k of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CHARGE_AGENCIES"]) delete process.env[k];
  }
});

test("nor by PayPal", async () => {
  const demo = await demoOf();
  Object.assign(process.env, { PAYPAL_EMAIL: "pay@example.com", VOUCHERS: "PILOT:100:3", CHARGE_AGENCIES: "2026-12-01" });
  try {
    // A demo about to run out, if it were one that paid.
    await prisma.agency.update({ where: { id: demo.id }, data: { paidUntil: new Date(Date.now() + 86_400_000) } });
    const by = { ...demo.users[0]!, agencyId: demo.id };
    for (const r of [await choosePlan(by, "solo"), await payFor(by), await saidPaid(by, "solo", 4900), await usePayPalVoucher(by, "PILOT")]) assert.equal(r.ok, false);
    await remindPayPal(10_000);
    const after = await demoOf();
    assert.deepEqual([owing(after, "ultra"), after.payTold, await prisma.planPayment.count({ where: { agencyId: demo.id } })], [null, null, 0]);
  } finally {
    await prisma.agency.update({ where: { id: demo.id }, data: { paidUntil: null } });
    for (const k of ["PAYPAL_EMAIL", "VOUCHERS", "CHARGE_AGENCIES"]) delete process.env[k];
  }
});

test("starting again clears it and fills a new one, and touches no one else's", async () => {
  const old = await demoOf();
  const other = await prisma.user.create({ data: { agencyId, email: `other-${Date.now()}@example.com`, firstName: "Tom", lastName: "Rae", role: "ADMIN", passwordHash: "x" } });
  const theirs = await openDemo(other);
  await restartDemo(owner);
  assert.equal(await prisma.agency.count({ where: { id: old.id } }), 0);
  assert.notEqual((await demoOf()).id, old.id);
  assert.ok(await prisma.user.findUnique({ where: { id: theirs.id } }));
  assert.ok(await prisma.agency.findUnique({ where: { id: agencyId } }));
});
