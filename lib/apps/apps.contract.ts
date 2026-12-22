import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";

import { prisma } from "@/lib/db";
import { CHANGES, READS, runChange, withApps, type OfficeCtx } from "@/lib/office";

import { finishSignIn, startSignIn } from "./oauth";
import { accountsOf, dropAccount, saveAccount } from "./store";
import type { AppProvider } from "./types";

// Someone's own email and calendar, against stand-ins for Google and
// Microsoft: signing in, renewing, reading, sending and replying, and that
// nobody can use anyone else's.

interface Seen {
  path: string;
  method: string;
  body: string;
  auth: string;
}
let server: Server;
const seen: Seen[] = [];
let lapsed = false;
let ctx: OfficeCtx;
let colleague: OfficeCtx;
const b64 = (s: string) => Buffer.from(s).toString("base64url");

function answer({ path, method, body }: Seen): unknown {
  if (path.endsWith("/token")) {
    if (lapsed) return 400;
    return { access_token: body.includes("refresh_token") ? "renewed" : "first", refresh_token: "again", expires_in: 3600, scope: path.includes("google") ? "openid https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar.events" : "openid User.Read Mail.Send https://graph.microsoft.com/Mail.Read Calendars.ReadWrite" };
  }
  if (path.includes("userinfo")) return { email: "Sam@Gmail.test" };
  if (path.includes("/me?")) return { mail: "sam@outlook.test" };
  if (method === "POST") return {};
  if (path.includes("/users/me/messages/")) return { id: "g1", threadId: "t1", internalDate: "1766400000000", snippet: "About &amp; the flat", payload: { headers: [{ name: "From", value: "Tom <tom@x.test>" }, { name: "Subject", value: "The flat" }, { name: "Message-ID", value: "<abc@x>" }], parts: [{ mimeType: "text/plain", body: { data: b64("Is it free? £1,450") } }, { filename: "plan.pdf", mimeType: "application/pdf" }] } };
  if (path.includes("/users/me/messages")) return { messages: [{ id: "g1" }] };
  if (path.includes("/calendars/primary/events")) return { items: [{ summary: "Dentist", start: { dateTime: "2026-12-29T10:00:00Z" }, end: { dateTime: "2026-12-29T11:00:00Z" } }] };
  if (path.includes("/me/messages/")) return { id: "m1", subject: "Hello", from: { emailAddress: { name: "Tom", address: "tom@x.test" } }, receivedDateTime: "2026-12-20T10:00:00Z", body: { content: "Is it free?" }, attachments: [{ name: "plan.pdf" }] };
  if (path.includes("/me/messages")) return { value: [{ id: "m1", subject: "Hello", bodyPreview: "Is it" }] };
  if (path.includes("/calendarView")) return { value: [{ subject: "Dentist", start: { dateTime: "2026-12-29T10:00:00.0000000" }, end: { dateTime: "2026-12-29T11:00:00.0000000" } }] };
  return 404;
}

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const s = { path: req.url ?? "", method: req.method ?? "", body, auth: req.headers.authorization ?? "" };
      seen.push(s);
      const a = answer(s);
      if (typeof a === "number") return res.writeHead(a).end(JSON.stringify({ error: "invalid_grant" }));
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(a));
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  Object.assign(process.env, { APPS_API_URL: `http://localhost:${(server.address() as { port: number }).port}`, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gs", MICROSOFT_CLIENT_ID: "mid", MICROSOFT_CLIENT_SECRET: "ms" });
  delete process.env.GOOGLE_READ_MAIL;
  const agency = await prisma.agency.create({ data: { name: "Apps Lettings", slug: `apps-${Date.now()}` } });
  const person = async (name: string): Promise<OfficeCtx> => {
    const u = await prisma.user.create({ data: { agencyId: agency.id, email: `${name.toLowerCase()}-${Date.now()}@apps.test`, passwordHash: "x", firstName: name, lastName: "Test" } });
    return { agencyId: agency.id, user: { id: u.id, email: u.email, agencyId: agency.id, firstName: name, lastName: "Test", role: "NEGOTIATOR" } };
  };
  ctx = await person("Sam");
  colleague = await person("Ana");
});
beforeEach(() => void (seen.length = 0));
after(async () => {
  await prisma.agency.delete({ where: { id: ctx.agencyId } });
  await prisma.$disconnect();
  server.close();
});

const me = () => ({ id: ctx.user.id!, agencyId: ctx.agencyId });
const read = (name: string, input: Record<string, unknown>, by = ctx) => READS[name]!.run(input, by) as Promise<never>;
async function connect(provider: AppProvider) {
  const { url, pending } = startSignIn(provider, ctx.user.id!, `https://app.test/api/apps/${provider}/callback`);
  const q = new URL(url).searchParams;
  assert.equal(q.get("state"), pending.state);
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.ok(!url.includes(pending.verifier));
  return saveAccount(me(), provider, await finishSignIn(pending, "code"));
}

test("signing in keeps the account sealed, and only then are the tools offered", async () => {
  assert.ok(!("send_email" in (await withApps(ctx, CHANGES))));
  assert.equal(await connect("google"), "sam@gmail.test");
  const [a] = await accountsOf(me());
  assert.ok(!a!.secrets.includes("again"));
  assert.ok("send_email" in (await withApps(ctx, CHANGES)));
  assert.ok(!("send_email" in (await withApps(colleague, CHANGES))));
});

test("Google sends and replies in the thread, and mail isn't read without permission for it", async () => {
  assert.match(((await read("my_email", {})) as { error: string }).error, /sending only/);
  const input = { to: "tom@x.test", subject: "Viewing at £1,450 a month, for the flat on Cotham Grove in Bristol", message: "Hi Tom,\nIt's free.\nSam" };
  const line = await CHANGES.send_email!.describe(input, ctx);
  assert.match(line!, /from sam@gmail\.test to tom@x\.test/);
  assert.ok(line!.includes(input.message));
  const r = await runChange("send_email", input, ctx);
  assert.ok(r.ok, r.message);
  const sent = Buffer.from((JSON.parse(seen.at(-1)!.body) as { raw: string }).raw, "base64url").toString();
  assert.match(sent, /^To: tom@x\.test\r\nSubject: =\?UTF-8\?B\?/);
  assert.ok(sent.split("\r\n").every((l) => l.length <= 78));
  assert.ok(Buffer.from(sent.split("\r\n\r\n")[1]!, "base64").toString().includes("It's free."));
  const audit = await prisma.auditEvent.findFirstOrThrow({ where: { agencyId: ctx.agencyId }, orderBy: { createdAt: "desc" } });
  assert.ok(!audit.summary.includes("It's free"), "what they wrote stays out of the agency's audit trail");
  await runChange("send_email", { to: "tom@x.test", message: "Yes", replyToMailId: "g1" }, ctx);
  const reply = JSON.parse(seen.at(-1)!.body) as { raw: string; threadId: string };
  assert.equal(reply.threadId, "t1");
  assert.match(Buffer.from(reply.raw, "base64url").toString(), /Subject: Re: The flat\r\nIn-Reply-To: <abc@x>/);
});

test("once Google allows reading, mail comes back in words", async () => {
  await prisma.appAccount.updateMany({ where: { userId: ctx.user.id!, provider: "google" }, data: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } });
  assert.deepEqual(((await read("my_email", { query: "flat" })) as { subject: string; preview: string }[]).map((m) => [m.subject, m.preview]), [["The flat", "About & the flat"]]);
  const mail = (await read("read_email", { mailId: "g1" })) as { body: string; attachments: string[] };
  assert.equal(mail.body, "Is it free? £1,450");
  assert.deepEqual(mail.attachments, ["plan.pdf"]);
});

test("Microsoft reads, sends, replies and adds appointments with guests", async () => {
  assert.equal(await connect("microsoft"), "sam@outlook.test");
  const account = "microsoft";
  assert.equal(((await read("my_email", { query: 'a "quoted" word', account })) as unknown[]).length, 1);
  assert.equal(((await read("read_email", { mailId: "m1", account })) as { body: string }).body, "Is it free?");
  assert.equal(((await read("my_calendar", { account })) as { title: string }[])[0]?.title, "Dentist");
  assert.ok((await runChange("send_email", { to: "tom@x.test", subject: "Hi", message: "Hello", account }, ctx)).ok);
  assert.equal(JSON.parse(seen.at(-1)!.body).message.toRecipients[0].emailAddress.address, "tom@x.test");
  assert.ok((await runChange("send_email", { to: "tom@x.test", message: "Yes", replyToMailId: "m1", account }, ctx)).ok);
  assert.match(seen.at(-1)!.path, /messages\/m1\/reply$/);
  assert.ok((await runChange("add_to_my_calendar", { title: "Valuation", day: "2027-07-01", from: "10:00", to: "11:00", guests: "tom@x.test", account }, ctx)).ok);
  const event = JSON.parse(seen.at(-1)!.body);
  assert.deepEqual(event.start, { dateTime: "2027-07-01T09:00:00", timeZone: "UTC" });
  assert.equal(event.attendees.length, 1);
});

test("a bad address or an extra line can't slip in", async () => {
  for (const to of ["nobody", "a@b.test\r\nBcc: spy@x.test", "Tom <tom@x.test>"]) {
    assert.equal(await CHANGES.send_email!.describe({ to, subject: "Hi", message: "x" }, ctx), null, to);
    assert.equal((await runChange("send_email", { to, subject: "Hi", message: "x" }, ctx)).ok, false);
  }
  await runChange("send_email", { to: "tom@x.test", subject: "Hi\r\nBcc: spy@x.test", message: "x", account: "google" }, ctx);
  assert.ok(!/^Bcc/m.test(Buffer.from(JSON.parse(seen.at(-1)!.body).raw, "base64url").toString()));
});

test("a sign-in renews itself, and says to connect again once it's been taken away", async () => {
  const soon = async () => prisma.appAccount.updateMany({ where: { userId: ctx.user.id! }, data: { secrets: (await import("@/lib/integrations/crypto")).seal({ access: "old", refresh: "again", until: Date.now() }) } });
  await soon();
  await read("my_calendar", { account: "google" });
  assert.equal(seen.at(-1)!.auth, "Bearer renewed");
  await soon();
  lapsed = true;
  assert.match(((await read("my_calendar", { account: "google" })) as { error: string }).error, /connect again/);
  assert.equal((await accountsOf(me())).find((a) => a.provider === "google")!.status, "RECONNECT");
  lapsed = false;
});

test("nobody else can use the account, and disconnecting takes it away", async () => {
  assert.match(((await read("my_calendar", {}, colleague)) as { error: string }).error, /isn't connected/);
  assert.equal((await runChange("send_email", { to: "tom@x.test", subject: "Hi", message: "x" }, colleague)).ok, false);
  assert.ok(await dropAccount(me(), "google"));
  assert.ok(seen.some((s) => s.path.includes("revoke")));
  assert.deepEqual((await accountsOf(me())).map((a) => a.provider), ["microsoft"]);
});
