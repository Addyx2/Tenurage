import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, mock, test } from "node:test";

import { prisma } from "@/lib/db";
import { CHANGES, READS, runChange, swarmpCtx } from "@/lib/office";

import { addStatement, confirmBank, finishBank, followAccount, linkBank, readBanks, tickPayments, unlinkBank } from "./bank";
import { landlordRent } from "./landlords";
import { pauseMessages, prepareMessages, sendRentMessage } from "./messages";
import { rentRow, rentRows, unplaced } from "./store";

// Payments against a real database, a stand-in for Yapily and one for Twilio:
// a link only ever asks to read, money in is matched or left for a person,
// late rent is texted once each time and only when it's sure, and nothing goes
// while messages are paused or a payment might be theirs.

interface Tx { date: string; amount: number; currency: string; status: string; description: string; payerDetails?: { name: string } }
const texts: { to: string; body: string }[] = [];
const asked: { method: string; path: string; body: Record<string, unknown>; consent: string }[] = [];
let transactions: Tx[] = [];
let bankStatus = 200;
let server: Server;
let agencyId = "";
let other = "";
let lin = "";
let aziz = "";
let landlordId = "";
let user = { id: "", firstName: "Alex", lastName: "Morgan" };
const LIN = "+447700900931";
const OWNER = "+447700900932";

const tx = (date: string, amount: number, description: string, name?: string): Tx => ({ date: `${date}T00:00:00Z`, amount, currency: "GBP", status: "BOOKED", description, payerDetails: name ? { name } : undefined });
const on = (day: string, time = "12:00") => mock.timers.setTime(Date.parse(`${day}T${time}:00Z`));
const office = (id = agencyId) => ({ agencyId: id, user: { ...user, email: "alex@rent.test", agencyId: id, role: "NEGOTIATOR" } });
const ready = () => prisma.rentMessage.findMany({ where: { agencyId, status: "READY" }, orderBy: { audience: "asc" } });

before(async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-04T12:00:00Z") });
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      const path = req.url!;
      if (path.includes("/Accounts/")) {
        const form = Object.fromEntries(new URLSearchParams(raw));
        if (form.Body) texts.push({ to: form.To!, body: form.Body });
        return res.end(JSON.stringify({ sid: `SM${texts.length}`, incoming_phone_numbers: [] }));
      }
      asked.push({ method: req.method!, path, body: raw ? JSON.parse(raw) : {}, consent: String(req.headers.consent ?? "") });
      if (req.headers.authorization !== `Basic ${Buffer.from("app:secret").toString("base64")}`) { res.statusCode = 401; return res.end("{}"); }
      const data = (d: unknown) => res.end(JSON.stringify({ data: d }));
      if (path === "/institutions") return data([{ id: "mock-business", name: "Mock Business", countries: [{ countryCode2: "GB" }], features: ["ACCOUNT_TRANSACTIONS"] }, { id: "fr", name: "Banque", countries: [{ countryCode2: "FR" }], features: ["ACCOUNT_TRANSACTIONS"] }]);
      if (path === "/account-auth-requests") return data({ id: "consent-1", authorisationUrl: "https://bank.test/allow" });
      if (path === "/consent-one-time-token") return data({ id: "consent-1", consentToken: "real-token", reconfirmBy: "2027-03-04T00:00:00Z" });
      if (path.startsWith("/consents/consent-1")) return data({ id: "consent-1", reconfirmBy: "2027-06-01T00:00:00Z" });
      if (bankStatus !== 200) { res.statusCode = bankStatus; return res.end("{}"); }
      if (path === "/accounts") return data([{ id: "acc", nickname: "Client account", currency: "GBP", accountIdentifications: [{ type: "ACCOUNT_NUMBER", identification: "12345678" }] }, { id: "acc-2", nickname: "Office", currency: "GBP" }]);
      const url = new URL(path, "http://x");
      return data(url.pathname === "/accounts/acc/transactions" && url.searchParams.get("offset") === "0" ? transactions.filter((t) => t.date >= url.searchParams.get("from")!) : []);
    });
  });
  await new Promise<void>((done) => server.listen(0, done));
  const base = `http://localhost:${(server.address() as { port: number }).port}`;
  Object.assign(process.env, { YAPILY_API_URL: base, YAPILY_APP_ID: "app", YAPILY_APP_SECRET: "secret", TWILIO_API_URL: base, TWILIO_ACCOUNT_SID: `AC${"4".repeat(32)}`, TWILIO_AUTH_TOKEN: "test", APP_URL: "https://tenurage.test" });
  delete process.env.TWILIO_FROM;
  delete process.env.RESEND_API_KEY;
  const stamp = Date.now() + Math.random();
  agencyId = (await prisma.agency.create({ data: { name: "Rent Test", slug: `rent-${stamp}`, phone: "0117 900 0000" } })).id;
  other = (await prisma.agency.create({ data: { name: "Other", slug: `rent-other-${stamp}` } })).id;
  await prisma.linkbot.create({ data: { agencyId, number: "+447700900930", numberStatus: "active" } });
  user = await prisma.user.create({ data: { agencyId, email: `alex-${stamp}@rent.test`, passwordHash: "x", firstName: "Alex", lastName: "Morgan" } });
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const let_ = (address: string, postcode: string) => prisma.property.create({ data: { agencyId, market: "LET", status: "LET", address, postcode, price: 1000 } });
  const [ashley, cotham, park] = [await let_("3 Ashley Hill, Bristol", "BS7 9LE"), await let_("14 Cotham Grove, Bristol", "BS6 6AL"), await let_("9 Park Row, Bristol", "BS1 5LJ")];
  lin = (await prisma.tenancy.create({ data: { agencyId, propertyId: ashley.id, tenants: "Grace Lin", phone: LIN, rent: 1850, startOn: d("2025-08-01") } })).id;
  aziz = (await prisma.tenancy.create({ data: { agencyId, propertyId: cotham.id, tenants: "Noor Aziz", rent: 1100, startOn: d("2026-02-01"), notices: { create: { agencyId, kind: "RENT", newRent: 1150, servedOn: d("2026-09-20"), effectiveOn: d("2026-12-01") } } } })).id;
  await prisma.tenancy.create({ data: { agencyId, propertyId: park.id, tenants: "Sol Reed", rent: 900, startOn: d("2026-02-01") } });
  landlordId = (await prisma.landlord.create({ data: { agencyId, name: "Ada Okoro", phone: OWNER } })).id;
  await prisma.ownership.create({ data: { agencyId, propertyId: ashley.id, owners: { create: { landlordId, shareBp: 10_000 } } } });
  await prisma.agreement.createMany({ data: [
    { agencyId, propertyId: ashley.id, landlordId, kind: "MANAGED", startOn: d("2025-08-01"), feeBp: 1200 },
    { agencyId, propertyId: park.id, landlordId, kind: "LET_ONLY", startOn: d("2026-02-01") },
  ] });
  await prisma.paymentSettings.create({ data: { agencyId, trackFrom: d("2026-12-01") } });
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, other] } } });
  await prisma.$disconnect();
  server.close();
});

test("a bank link asks only to read accounts and payments, and belongs to one agency", async () => {
  const r = await linkBank(agencyId, user.id, "mock-business");
  assert.ok(r.ok && r.url === "https://bank.test/allow");
  assert.equal((await linkBank(agencyId, user.id, "fr")).ok, false, "UK banks only");
  const request = asked.find((a) => a.path === "/account-auth-requests")!.body as { accountRequest: unknown; oneTimeToken: boolean; callback: string };
  assert.deepEqual(request.accountRequest, { featureScope: ["ACCOUNTS", "ACCOUNT_TRANSACTIONS"] });
  assert.equal(request.oneTimeToken, true);
  const state = new URL(request.callback).searchParams.get("state")!;
  assert.equal((await finishBank(other, state, "ott")).ok, false, "another agency can't finish it");
  assert.equal((await finishBank(agencyId, "made-up", "ott")).ok, false);
  assert.ok((await finishBank(agencyId, state, "ott")).ok);
  assert.equal((await finishBank(agencyId, state, "ott")).ok, false, "only once");
  const link = await prisma.bankLink.findFirstOrThrow({ where: { agencyId }, include: { accounts: true } });
  assert.doesNotMatch(link.secrets!, /real-token/, "the token is sealed");
  assert.deepEqual(link.accounts.map((a) => a.followed), [false, false], "nothing is read until someone says so");
});

test("reads money in, matches what's certain, and leaves the rest", async () => {
  transactions = [tx("2026-12-01", 1150, "NOOR AZIZ RENT", "N Aziz"), tx("2026-12-01", 1150, "NOOR AZIZ RENT", "N Aziz"), tx("2026-12-02", -500, "ROOFER"), tx("2026-12-02", 77.7, "REFUND"), { ...tx("2026-12-03", 1850, "G LIN"), status: "PENDING" }];
  const account = await prisma.bankAccount.findFirstOrThrow({ where: { agencyId, externalId: "acc" } });
  assert.equal(await followAccount(other, account.id, true), false, "not another agency's");
  await followAccount(agencyId, account.id, true);
  assert.deepEqual(await readBanks(agencyId), []);
  assert.deepEqual(await readBanks(agencyId), [], "reading again changes nothing");
  assert.equal(asked.at(-1)!.consent, "real-token");
  assert.equal(asked.some((a) => a.path.startsWith("/accounts/acc-2")), false, "the office account isn't read");
  const kept = await prisma.bankPayment.findMany({ where: { agencyId }, orderBy: { amountPence: "asc" } });
  assert.deepEqual(kept.map((p) => p.amountPence), [7_770, 115_000, 115_000], "two equal payments are two; money out and pending aren't kept");
  const a = (await rentRow(agencyId, aziz))!;
  assert.equal(a.ledger.lines[0]!.amountPence, 115_000, "the new rent, from its first day");
  assert.equal(a.ledger.owedPence, 0);
  assert.deepEqual((await rentRows(agencyId)).map((r) => r.tenancy.tenants).sort(), ["Grace Lin", "Noor Aziz"], "let-only rent isn't the agency's");
});

test("late rent waits for approval, and is texted once", async () => {
  const l = (await rentRow(agencyId, lin))!;
  assert.equal(l.status.state, "overdue");
  const [m] = await ready();
  assert.equal((await ready()).length, 1);
  assert.equal(m!.tenancyId, lin);
  assert.equal(texts.length, 0, "nothing goes by itself");
  on("2026-12-04", "21:00");
  assert.equal((await sendRentMessage(agencyId, m!.id, user)).ok, false, "not at night");
  on("2026-12-04");
  assert.equal((await sendRentMessage(other, m!.id, user)).ok, false, "not another agency's");
  const both = await Promise.all([sendRentMessage(agencyId, m!.id, user), runChange("send_rent_text", { messageId: m!.id, text: m!.body }, office())]);
  assert.equal(both.filter((r) => r.ok).length, 1, "pressing twice sends once");
  assert.deepEqual([texts.length, texts[0]!.to], [1, LIN]);
  assert.match(texts[0]!.body, /^Rent Test: Hi Grace, the rent of £1,850 for 3 Ashley Hill was due on 1 December/);
  await prepareMessages(agencyId);
  assert.equal((await ready()).length, 0);
});

test("a payment that might be theirs holds everything back", async () => {
  on("2026-12-10");
  transactions.push(tx("2026-12-09", 1000, "LIN PART RENT"));
  await readBanks(agencyId);
  assert.equal((await ready()).length, 0);
  const p = (await unplaced(agencyId)).find((x) => x.amountPence === 100_000)!;
  assert.equal(p.suggestions[0]!.tenancyId, lin);
  await prisma.bankPayment.update({ where: { id: p.id }, data: { status: "MATCHED", tenancyId: lin, matchedBy: "Alex Morgan" } });
  await prepareMessages(agencyId);
  const now = await ready();
  assert.deepEqual(now.map((m) => m.audience), ["LANDLORD", "TENANT"]);
  assert.match(now[1]!.body, /£850 of the rent/);
  assert.match(now[0]!.body, /^Hi Ada, £850 of rent for 3 Ashley Hill is late/);
});

test("a pause stops messages until it ends", async () => {
  assert.equal(await pauseMessages(other, lin, "x", null, "x"), false);
  assert.ok(await pauseMessages(agencyId, lin, "Breathing Space", "2026-12-10", "Alex Morgan"));
  await prepareMessages(agencyId);
  assert.equal((await ready()).length, 0);
  on("2026-12-11");
  await readBanks(agencyId);
  assert.equal((await ready()).length, 2);
});

test("asked, Swarmp says who's late, shows the whole text, and needs someone to approve it", async () => {
  const rent = async () => (await READS.rent!.run({ owing: true }, office())) as { tenancies: { tenancyId: string; owed: string; textsWaiting: { messageId: string; text: string }[] }[] };
  const row = (await rent()).tenancies.find((t) => t.tenancyId === lin)!;
  assert.equal(row.owed, "£850");
  assert.equal(row.textsWaiting.length, 2);
  const [m] = row.textsWaiting;
  const send = { messageId: m!.messageId, text: m!.text };
  assert.ok((await CHANGES.send_rent_text!.describe(send, office()))!.includes(m!.text));
  assert.equal(await CHANGES.send_rent_text!.describe(send, office(other)), null);
  assert.equal((await runChange("send_rent_text", send, swarmpCtx(agencyId))).ok, false, "not by itself");
  assert.equal((await runChange("send_rent_text", send, office(other))).ok, false);
  assert.equal((await runChange("pause_rent_texts", { tenancyId: lin, reason: "x" }, office(other))).ok, false);
  assert.ok((await runChange("pause_rent_texts", { tenancyId: lin, reason: "Agreed a plan" }, office())).ok);
  assert.equal((await ready()).length, 0);
  assert.equal((await runChange("resume_rent_texts", { tenancyId: lin }, office(other))).ok, false);
  assert.ok((await runChange("resume_rent_texts", { tenancyId: lin }, office())).ok);
  assert.equal((await ready()).length, 2);
  const { landlords } = (await READS.landlord_rent!.run({}, office())) as { landlords: { name: string }[] };
  assert.deepEqual(landlords.map((l) => l.name), ["Ada Okoro"]);
});

test("switched on, Swarmp sends them itself, and tells the landlord when it's in", async () => {
  await prisma.paymentSettings.updateMany({ where: { NOT: { agencyId } }, data: { checkedAt: new Date("2027-01-31") } });
  await prisma.paymentSettings.update({ where: { agencyId }, data: { autoTenants: true, autoLandlords: true, checkedAt: null } });
  texts.length = 0;
  assert.equal(await tickPayments(new Date(), 5), 1);
  assert.deepEqual(texts.map((t) => t.to).sort(), [LIN, OWNER]);
  assert.equal(await tickPayments(new Date(), 5), 0, "looked at just now");
  on("2026-12-15");
  await tickPayments(new Date(), 1);
  assert.equal(texts.length, 2);
  const item = await prisma.inboxItem.findFirstOrThrow({ where: { agencyId } });
  assert.match(item.title, /^Ring Grace Lin/);
  transactions.push(tx("2026-12-15", 850, "G LIN REST OF RENT"));
  on("2026-12-16");
  await tickPayments(new Date(), 1);
  assert.equal(texts.length, 3);
  assert.match(texts[2]!.body, /has now been paid/);
  assert.equal(texts[2]!.to, OWNER);
  assert.ok((await prisma.inboxItem.findUniqueOrThrow({ where: { id: item.id } })).doneAt, "nobody has to ring any more");
});

test("shows each landlord what came in, after the agency's percentage", async () => {
  const { landlords, unowned } = await landlordRent(agencyId, "2026-12");
  assert.equal(landlords.length, 1);
  assert.deepEqual([landlords[0]!.properties[0]!.inPence, landlords[0]!.properties[0]!.feePence, landlords[0]!.theirsPence], [185_000, 22_200, 162_800]);
  assert.equal(unowned.length, 1);
});

test("says when the bank's permission has ended, and gives it back when unlinked", async () => {
  bankStatus = 403;
  const [problem] = await readBanks(agencyId);
  assert.match(problem!, /permission has ended/);
  const link = await prisma.bankLink.findFirstOrThrow({ where: { agencyId } });
  assert.equal(link.status, "EXPIRED");
  bankStatus = 200;
  assert.ok((await confirmBank(agencyId, link.id)).ok);
  assert.equal((await unlinkBank(other, link.id)).ok, false);
  assert.ok((await unlinkBank(agencyId, link.id)).ok);
  assert.ok(asked.some((a) => a.method === "DELETE" && a.path.startsWith("/consents/consent-1")));
  assert.equal(await prisma.bankAccount.count({ where: { agencyId } }), 1, "the account with payments stays");
  assert.ok(await prisma.bankPayment.count({ where: { agencyId } }));
});

test("statements work without a link, and can't leave a gap", async () => {
  const csv = (rows: string) => `Date,Description,Amount\n${rows}`;
  const { id: accountId } = await prisma.bankAccount.findFirstOrThrow({ where: { agencyId } });
  const gap = await addStatement(agencyId, csv("20/12/2026,X,1"), { from: "2026-12-20", to: "2026-12-20" }, { accountId });
  assert.equal(gap.ok, false);
  on("2027-01-05");
  assert.equal((await addStatement(other, csv("20/12/2026,X,1"), { from: "2026-12-16", to: "2027-01-04" }, { accountId })).ok, false);
  const good = csv("02/01/2027,LIN G RENT,1850.00\n03/01/2027,ROOFER,-90.00");
  const r = await addStatement(agencyId, good, { from: "2026-12-16", to: "2027-01-04" }, { accountId });
  assert.deepEqual(r, { ok: true, added: 1, already: 0, matched: 1, skipped: 0 });
  const again = await addStatement(agencyId, good, { from: "2026-12-16", to: "2027-01-04" }, { accountId });
  assert.ok(again.ok && again.added === 0 && again.already === 1);
  assert.equal((await rentRow(agencyId, lin))!.ledger.owedPence, 0);
});
