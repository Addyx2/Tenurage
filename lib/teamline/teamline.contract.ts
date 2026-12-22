import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { prisma } from "@/lib/db";
import { giveToTeam, receiveEnquiry, receiveText } from "@/lib/reception/enquiries";

import { addToGroup, chatsFor, createGroup, leaveGroup, markChatRead, messageColleague, openDirect, readChat, sendMessage, unreadMessages } from "./chat";
import { finishItem, passItem, reopenItem, takeItem } from "./handle";
import { closeInbox, enquiryKey, inboxCounts, inboxFor, markInboxRead, repairKey, sendToInbox } from "./inbox";
import { teamlinePulse } from "./pulse";

// Teamline against a real database: what's sent arrives once, two people can't
// take the same thing, the enquiry follows its item, and nobody reads a chat
// they aren't in or anything of another agency's.

type Who = { id: string; agencyId: string };
let agencyId = "";
let otherAgencyId = "";
let ana: Who, ben: Who, cat: Who, stranger: Who;
const stamp = Date.now();

const person = async (agency: string, firstName: string): Promise<Who> => {
  const u = await prisma.user.create({ data: { agencyId: agency, email: `${firstName}-${stamp}@teamline.test`.toLowerCase(), passwordHash: "x", firstName, lastName: "Test" } });
  return { id: u.id, agencyId: agency };
};

before(async () => {
  agencyId = (await prisma.agency.create({ data: { name: "Teamline Lettings", slug: `teamline-${stamp}` } })).id;
  otherAgencyId = (await prisma.agency.create({ data: { name: "Other", slug: `teamline-other-${stamp}` } })).id;
  [ana, ben, cat] = [await person(agencyId, "Ana"), await person(agencyId, "Ben"), await person(agencyId, "Cat")];
  stranger = await person(otherAgencyId, "Stranger");
});

after(async () => {
  await prisma.agency.deleteMany({ where: { id: { in: [agencyId, otherAgencyId] } } });
  await prisma.$disconnect();
});

test("the same key is one item, and it opens again when sent again", async () => {
  const first = await sendToInbox(agencyId, { from: "swarmp", kind: "viewing", title: "Show Tom round", key: "viewing:1", userId: ana.id, href: "/calendar" });
  await markInboxRead(ana, [first!.id]);
  const again = await sendToInbox(agencyId, { from: "swarmp", kind: "viewing", title: "Show Tom round at 5", key: "viewing:1" });
  assert.equal(again!.id, first!.id);
  assert.equal(again!.userId, ana.id); // left out, so she keeps it
  assert.ok(again!.readAt);
  await closeInbox(agencyId, "viewing:1", ana.id);
  assert.equal((await inboxFor(ana)).length, 0);
  const reopened = await sendToInbox(agencyId, { from: "swarmp", kind: "viewing", title: "Show Tom round", key: "viewing:1" });
  assert.equal(reopened!.doneAt, null);
  assert.equal(reopened!.readAt, null);
  await closeInbox(agencyId, "viewing:1");
});

test("two sent at the same moment with one key are one item", async () => {
  const both = await Promise.all([1, 2, 3, 4].map(() => sendToInbox(agencyId, { from: "swarmp", kind: "task", title: "Once", key: "once" })));
  assert.equal(new Set(both.map((i) => i!.id)).size, 1);
  await closeInbox(agencyId, "once");
});

test("only a page in Tenurage is kept as a link", async () => {
  for (const [href, kept] of [["/reception/a?b=1", true], ["https://evil.example", false], ["//evil.example", false], ["/\\evil.example", false], ["javascript:alert(1)", false]] as const) {
    const i = await sendToInbox(agencyId, { from: "swarmp", kind: "task", title: "Link", key: "link", href });
    assert.equal(i!.href, kept ? href : null, href);
  }
  await closeInbox(agencyId, "link");
});

test("nothing crosses between agencies", async () => {
  assert.equal(await sendToInbox(agencyId, { from: "swarmp", kind: "task", title: "x", userId: stranger.id }), null);
  const theirs = await receiveEnquiry(otherAgencyId, { source: "email", email: "a@b.example", message: "hello" });
  assert.equal(await sendToInbox(agencyId, { from: "swarmp", kind: "enquiry", title: "x", enquiryId: theirs.id }), null);
  const item = await sendToInbox(agencyId, { from: "office", kind: "task", title: "Ours" });
  assert.equal(await takeItem(stranger, item!.id), false);
  assert.equal(await passItem(stranger, item!.id, stranger.id), false);
  assert.equal(await finishItem(stranger, item!.id), false);
  assert.equal(await passItem(ana, item!.id, stranger.id), false);
  assert.equal((await inboxFor(stranger, "all")).length, 0);
  await finishItem(ana, item!.id);
});

test("an enquiry given to Teamline arrives, and follows its item", async () => {
  const e = await receiveEnquiry(agencyId, { source: "phone", name: "Helen Cross", phone: "+447700900211", message: "Please value my house" });
  await giveToTeam(agencyId, e.id, null, ana.id);
  const now = () => prisma.enquiry.findUniqueOrThrow({ where: { id: e.id } });
  const [item] = await inboxFor(ana, "free");
  assert.equal(item!.enquiryId, e.id);
  assert.equal(item!.enquiry!.message, "Please value my house");
  assert.deepEqual((await Promise.all([takeItem(ana, item!.id), takeItem(ben, item!.id)])).filter(Boolean).length, 1);
  const holder = (await prisma.inboxItem.findUniqueOrThrow({ where: { id: item!.id } })).userId;
  assert.equal((await now()).assigneeId, holder);

  assert.ok(await passItem(ana, item!.id, cat.id));
  assert.equal((await now()).assigneeId, cat.id);
  assert.deepEqual(await inboxCounts(cat), { mine: 1, fresh: 1, free: 0 });

  assert.ok(await finishItem(cat, item!.id));
  assert.equal((await now()).status, "DONE");
  assert.ok(await reopenItem(ben, item!.id));
  assert.deepEqual([(await now()).status, (await now()).assigneeId], ["TEAM", ben.id]);

  // Erasing the enquiry leaves nothing of it behind.
  await prisma.enquiry.delete({ where: { id: e.id } });
  assert.equal(await prisma.inboxItem.count({ where: { id: item!.id } }), 0);
});

test("another text from them makes it new again", async () => {
  const { enquiry } = await receiveText(agencyId, "+447700900212", "My boiler is broken");
  await giveToTeam(agencyId, enquiry.id, ben.id, ana.id);
  const key = { agencyId_key: { agencyId, key: enquiryKey(enquiry.id) } };
  await markInboxRead(ben, [(await prisma.inboxItem.findUniqueOrThrow({ where: key })).id]);
  assert.equal((await inboxCounts(ben)).fresh, 0);
  await receiveText(agencyId, "+447700900212", "It's leaking now");
  assert.equal((await inboxCounts(ben)).fresh, 1);
  assert.match((await inboxFor(ben))[0]!.enquiry!.message, /leaking now/);
});

test("a repair's holder changes with its item, but finishing the item leaves the repair open", async () => {
  const p = await prisma.property.create({ data: { agencyId, market: "LET", address: "1 Test Road", postcode: "BS1 1AA", price: 900 } });
  const r = await prisma.repair.create({ data: { agencyId, propertyId: p.id, title: "Tap" } });
  const item = await sendToInbox(agencyId, { from: "office", kind: "repair", title: "Tap", repairId: r.id });
  assert.equal(item!.key, repairKey(r.id));
  await takeItem(ana, item!.id);
  await finishItem(ana, item!.id);
  const after = await prisma.repair.findUniqueOrThrow({ where: { id: r.id } });
  assert.deepEqual([after.assigneeId, after.status], [ana.id, "OPEN"]);
});

test("two people have one chat, whoever opens it", async () => {
  const [a, b] = await Promise.all([openDirect(ana, ben.id), openDirect(ben, ana.id)]);
  assert.equal(a, b);
  // Many pairs at once: opening from both sides mustn't lock up.
  const crowd = await Promise.all(["F", "G", "H", "I", "J", "K"].map((n) => person(agencyId, n)));
  await Promise.all(crowd.flatMap((x) => [openDirect(x, ana.id), openDirect(ana, x.id)]));
  assert.equal(await openDirect(ana, ana.id), null);
  assert.equal(await openDirect(ana, stranger.id), null);
  assert.ok((await messageColleague(ana, ben.id, "Morning")).ok);
  assert.equal(await unreadMessages(ben), 1);
  assert.equal(await unreadMessages(ana), 0);
  const chat = await readChat(ben, a!);
  assert.deepEqual([chat!.title, chat!.messages.map((m) => [m.body, m.mine])], ["Ana Test", [["Morning", false]]]);
  await markChatRead(ben, a!, chat!.messages[0]!.at);
  assert.equal(await unreadMessages(ben), 0);
});

test("nobody reads or writes in a chat they aren't in", async () => {
  const id = (await openDirect(ana, ben.id))!;
  for (const who of [cat, stranger]) {
    assert.equal(await readChat(who, id), null);
    assert.equal((await sendMessage(who.agencyId, who.id, id, "hi")).ok, false);
    assert.equal(await addToGroup(who, id, [who.id]), false);
    assert.ok(!(await chatsFor(who)).some((c) => c.id === id));
  }
  assert.equal(await addToGroup(ana, id, [cat.id]), false); // two people stays two people
  assert.equal((await sendMessage(otherAgencyId, null, id, "hi")).ok, false);
});

test("a message to everyone reaches people who haven't opened chat", async () => {
  const dee = await person(agencyId, "Dee");
  const everyone = (await chatsFor(ana)).find((c) => c.kind === "everyone")!;
  await sendMessage(agencyId, ana.id, everyone.id, "Office closed Friday");
  assert.equal(await unreadMessages(dee), 1);
  assert.equal((await chatsFor(stranger)).filter((c) => c.last).length, 0);
  // Someone who joins the agency later doesn't start with a pile of old messages.
  const eve = await person(agencyId, "Eve");
  assert.equal((await chatsFor(eve)).find((c) => c.kind === "everyone")!.unread, 0);
});

test("groups: add, speak, Swarmp speaks, leave", async () => {
  const id = (await createGroup(ana, "Saturday viewings", [ben.id, stranger.id]))!;
  assert.deepEqual((await readChat(ana, id))!.people.map((p) => p.firstName), ["Ana", "Ben"]);
  assert.ok(await addToGroup(ben, id, [cat.id]));
  assert.ok((await sendMessage(agencyId, null, id, "Three are booked")).ok);
  assert.equal((await readChat(cat, id))!.messages[0]!.bySwarmp, true);
  await leaveGroup(cat, id);
  assert.equal(await readChat(cat, id), null);
  await leaveGroup(ana, id);
  await leaveGroup(ben, id);
  assert.equal(await prisma.chat.count({ where: { id } }), 0);
});

test("someone who has left can't be messaged, and what they said stays", async () => {
  const id = (await openDirect(ana, cat.id))!;
  await sendMessage(agencyId, cat.id, id, "Bye");
  await prisma.user.update({ where: { id: cat.id }, data: { deactivatedAt: new Date() } });
  assert.equal((await sendMessage(agencyId, ana.id, id, "Wait")).ok, false);
  const chat = await readChat(ana, id);
  assert.deepEqual([chat!.closed, chat!.messages[0]!.by], [true, "Cat Test"]);
});

test("the stamp changes when something arrives", async () => {
  const one = await teamlinePulse(ana.id, agencyId);
  await sendToInbox(agencyId, { from: "swarmp", kind: "task", title: "New", userId: ana.id });
  assert.notEqual((await teamlinePulse(ana.id, agencyId)).stamp, one.stamp);
});
