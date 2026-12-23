import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";

// Every email Tenurage sends goes out through Resend, to the right person and
// with a link to what it's about. Resend is stood in for.

interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
}
const mails: Mail[] = [];
const realFetch = globalThis.fetch;
const SITE = "https://app.example.com";
let agencyId = "";
let nia: Awaited<ReturnType<typeof prisma.user.create>>;
let sam: typeof nia;

const sent = async (work: () => Promise<unknown>) => {
  mails.length = 0;
  await work();
  return [...mails];
};
const only = (list: Mail[], to: string, path: string) => {
  assert.deepEqual(list.map((m) => m.to), [to]);
  assert.ok(list[0]!.text.endsWith(`:\n\n${SITE}${path}`), list[0]!.text);
  assert.equal(list[0]!.from, "Tenurage <hello@example.com>");
};

before(async () => {
  // Read as lib/email.ts loads, so what's tested is imported after this.
  Object.assign(process.env, { RESEND_API_KEY: "re_test", EMAIL_FROM: "Tenurage <hello@example.com>", APP_URL: SITE });
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "TWILIO_ACCOUNT_SID"]) delete process.env[k];
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer re_test");
    mails.push(JSON.parse(String(init?.body)) as Mail);
    return Response.json({ id: "1" });
  };
  const n = Date.now();
  agencyId = (await prisma.agency.create({ data: { name: "Post Lettings", slug: `post-${n}`, plan: "mega" } })).id;
  const add = (firstName: string) => prisma.user.create({ data: { agencyId, email: `${firstName.toLowerCase()}-${n}@example.com`, firstName, lastName: "Cole", role: "ADMIN", passwordHash: "x" } });
  [nia, sam] = [await add("Nia"), await add("Sam")];
});

after(async () => {
  globalThis.fetch = realFetch;
  await prisma.agency.delete({ where: { id: agencyId } });
  await prisma.$disconnect();
});

test("someone new gets a link to choose a password", async () => {
  const { addMember } = await import("@/lib/team");
  const { userForResetToken } = await import("@/lib/reset");
  const [mail, ...more] = await sent(() => addMember(nia, { firstName: "Ola", lastName: "Reid", email: `ola-${Date.now()}@example.com`, role: "NEGOTIATOR" }));
  assert.equal(more.length, 0);
  assert.match(mail!.subject, /Join Post Lettings/);
  const token = new URL(mail!.text.match(/https:\S+/)![0]).searchParams.get("token")!;
  assert.equal((await userForResetToken(token))?.email, mail!.to);
  await prisma.user.deleteMany({ where: { agencyId, firstName: "Ola" } });
});

test("an enquiry given to someone is emailed once, with a link to it", async () => {
  const { giveToTeam, receiveEnquiry } = await import("@/lib/reception/enquiries");
  const e = await receiveEnquiry(agencyId, { source: "email", name: "Dan Okafor", email: "dan@example.com", message: "Is the flat still free?" });
  only(await sent(() => giveToTeam(agencyId, e.id, sam.id, nia.id)), sam.email, `/reception/${e.id}`);
});

test("something put in someone's inbox is emailed to them, and not to whoever sent it", async () => {
  const { sendToInbox } = await import("./inbox");
  const task = (userId: string) => sendToInbox(agencyId, { from: "office", kind: "task", key: `t-${userId}`, title: "Collect the keys", href: "/calendar", userId, sentById: nia.id });
  only(await sent(() => task(sam.id)), sam.email, "/teamline/inbox");
  assert.equal((await sent(() => task(nia.id))).length, 0);
});

test("what an applicant needs a person for goes to everyone in the office", async () => {
  const { passToOffice } = await import("@/lib/linkbot/inbound");
  const list = await sent(() => passToOffice(agencyId, { id: "", firstName: "Priya", lastName: "Shah", phone: null }, "question", "Is there parking?"));
  const e = await prisma.enquiry.findFirstOrThrow({ where: { agencyId, name: "Priya Shah" } });
  assert.deepEqual(list.map((m) => m.to).sort(), [nia.email, sam.email].sort());
  assert.ok(list.every((m) => m.text.endsWith(`${SITE}/reception/${e.id}`)));
});

test("a colleague's answer is emailed to someone with no mobile here", async () => {
  const { tellColleague } = await import("@/lib/push/call");
  only(await sent(() => tellColleague(agencyId, sam.id, nia.id, "On my way", "by text")), nia.email, `/push/texts/user-${sam.id}`);
});
