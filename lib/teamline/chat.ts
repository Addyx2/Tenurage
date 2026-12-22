import { prisma } from "@/lib/db";
import { ASSISTANT } from "@/lib/assistant";

// Chat between people in Teamline: the whole office, two people, or a group.
// A chat is private to its members, admins included, so everything here takes
// who's asking and answers nothing about a chat they aren't in.

export const EVERYONE = "everyone";
export const MAX_CHAT_MESSAGE = 4000;
const MAX_GROUP = 50;

export interface Who {
  id: string;
  agencyId: string;
}
interface Colleague {
  id: string;
  firstName: string;
  lastName: string;
  deactivatedAt: Date | null;
}

const person = { select: { id: true, firstName: true, lastName: true, deactivatedAt: true } } as const;
export const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;

export type ChatKind = "everyone" | "direct" | "group";
export const chatKind = (c: { key: string | null }): ChatKind => (c.key === EVERYONE ? "everyone" : c.key ? "direct" : "group");

/** What a chat is called for one of its members: the other person, the group's name, or who's in it. */
export function chatTitle(c: { key: string | null; name: string; members: { user: Colleague }[] }, me: string): string {
  const kind = chatKind(c);
  if (kind === "everyone") return "Everyone";
  const others = c.members.map((m) => m.user).filter((u) => u.id !== me);
  if (kind === "direct") return others[0] ? fullName(others[0]) : "Just you";
  return c.name || others.map((u) => u.firstName).join(", ") || "Just you";
}

/** Made the first time. Opened by two people at once, it's still one chat. */
async function chatWithKey(agencyId: string, key: string) {
  await prisma.chat.createMany({ data: [{ agencyId, key }], skipDuplicates: true });
  return prisma.chat.findUniqueOrThrow({ where: { agencyId_key: { agencyId, key } }, select: { id: true } });
}

/** Puts people in a chat, always in the same order: two requests adding the same people in different orders would block each other. */
const join = (chatId: string, userIds: string[], readAt = new Date()) => prisma.chatMember.createMany({ data: [...userIds].sort().map((userId) => ({ chatId, userId, readAt })), skipDuplicates: true });

/** The office's own chat, with this person in it. */
async function joinEveryone(user: Who): Promise<void> {
  if (await prisma.chatMember.findFirst({ where: { userId: user.id, chat: { agencyId: user.agencyId, key: EVERYONE } }, select: { chatId: true } })) return;
  const chat = await chatWithKey(user.agencyId, EVERYONE);
  await join(chat.id, [user.id]);
}

const colleagues = (user: Who, ids: string[]) => prisma.user.findMany({ where: { id: { in: ids.filter((i) => i !== user.id) }, agencyId: user.agencyId, deactivatedAt: null }, select: { id: true } });

/** The chat between two people, made the first time. Null when there's nobody to talk to. */
export async function openDirect(user: Who, otherId: string): Promise<string | null> {
  const [other] = await colleagues(user, [otherId]);
  if (!other) return null;
  const key = [user.id, other.id].sort().join(":");
  const chat = await chatWithKey(user.agencyId, key);
  await join(chat.id, [user.id, other.id]);
  return chat.id;
}

/** A group with these people, who all see each other and everything said in it. */
export async function createGroup(user: Who, name: string, ids: string[]): Promise<string | null> {
  const others = await colleagues(user, [...new Set(ids)].slice(0, MAX_GROUP));
  if (!others.length) return null;
  const chat = await prisma.chat.create({ data: { agencyId: user.agencyId, name: name.trim().slice(0, 60), createdById: user.id, members: { create: [user, ...others].map((u) => ({ userId: u.id })) } } });
  return chat.id;
}

const mine = (user: Who, chatId: string) => prisma.chat.findFirst({ where: { id: chatId, agencyId: user.agencyId, members: { some: { userId: user.id } } }, include: { members: { include: { user: person } } } });

/** Adds people to a group. They can read what was said before. */
export async function addToGroup(user: Who, chatId: string, ids: string[]): Promise<boolean> {
  const chat = await mine(user, chatId);
  if (!chat || chatKind(chat) !== "group") return false;
  const others = await colleagues(user, [...new Set(ids)].slice(0, Math.max(0, MAX_GROUP - chat.members.length)));
  await join(chatId, others.map((u) => u.id));
  return others.length > 0;
}

/** Leaves a group. The last one out deletes it. */
export async function leaveGroup(user: Who, chatId: string): Promise<void> {
  const chat = await mine(user, chatId);
  if (!chat || chatKind(chat) !== "group") return;
  await prisma.chatMember.deleteMany({ where: { chatId, userId: user.id } });
  await prisma.chat.deleteMany({ where: { id: chatId, members: { none: {} } } });
}

export interface ChatLine {
  id: string;
  kind: ChatKind;
  title: string;
  people: number;
  last: { body: string; by: string; mine: boolean; at: Date } | null;
  unread: number;
}

/** This person's chats, the latest first, each with its last message and how many they haven't read. */
export async function chatsFor(user: Who): Promise<ChatLine[]> {
  await joinEveryone(user);
  const [chats, unread] = await Promise.all([
    prisma.chat.findMany({
      where: { agencyId: user.agencyId, members: { some: { userId: user.id } } },
      include: { members: { include: { user: person } }, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
      orderBy: { lastAt: "desc" },
      take: 200,
    }),
    unreadByChat(user),
  ]);
  return chats
    // Opening a chat with someone doesn't list it until something is said.
    .filter((c) => c.messages.length > 0 || chatKind(c) !== "direct")
    .map((c) => {
      const m = c.messages[0];
      return {
        id: c.id,
        kind: chatKind(c),
        title: chatTitle(c, user.id),
        people: c.members.filter((x) => !x.user.deactivatedAt).length,
        last: m ? { body: m.body, by: m.byName.split(" ")[0]!, mine: m.userId === user.id, at: m.createdAt } : null,
        unread: unread.get(c.id) ?? 0,
      };
    });
}

async function unreadByChat(user: Who): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ chatId: string; n: number }[]>`
    SELECT m."chatId", COUNT(*)::int AS n
    FROM "ChatMember" me
    JOIN "ChatMessage" m ON m."chatId" = me."chatId" AND m."createdAt" > me."readAt" AND m."userId" IS DISTINCT FROM me."userId"
    WHERE me."userId" = ${user.id}
    GROUP BY m."chatId"`;
  return new Map(rows.map((r) => [r.chatId, r.n]));
}

export const unreadMessages = async (user: Who): Promise<number> => [...(await unreadByChat(user)).values()].reduce((a, b) => a + b, 0);

/** One chat and its latest messages, oldest first. Null when they aren't in it. */
export async function readChat(user: Who, chatId: string, take = 100) {
  const chat = await mine(user, chatId);
  if (!chat) return null;
  const latest = await prisma.chatMessage.findMany({ where: { chatId }, orderBy: { createdAt: "desc" }, take: take + 1 });
  const kind = chatKind(chat);
  const members = chat.members.map((m) => m.user);
  const people = members.filter((u) => !u.deactivatedAt).sort((a, b) => a.firstName.localeCompare(b.firstName));
  return {
    id: chat.id,
    kind,
    title: chatTitle(chat, user.id),
    people,
    /** The other person has left the agency, so there's nobody to read an answer. */
    closed: kind === "direct" && people.length < 2,
    more: latest.length > take,
    messages: latest.slice(0, take).reverse().map((m) => ({ id: m.id, body: m.body, by: m.byName, bySwarmp: !m.userId && m.byName === ASSISTANT, mine: m.userId === user.id, userId: m.userId, at: m.createdAt })),
  };
}

/** Read up to a moment: the last message they've seen. Never goes backwards. */
export async function markChatRead(user: Who, chatId: string, upTo: Date): Promise<void> {
  await prisma.chatMember.updateMany({ where: { chatId, userId: user.id, readAt: { lt: upTo } }, data: { readAt: upTo } });
}

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Says something in a chat. `fromId` is who's speaking, who must be in it;
 * null is Swarmp itself, which can speak in any of the agency's chats.
 */
export async function sendMessage(agencyId: string, fromId: string | null, chatId: string, text: string): Promise<SendResult> {
  const body = text.trim().slice(0, MAX_CHAT_MESSAGE);
  if (!body) return { ok: false, error: "Write a message first" };
  const chat = await prisma.chat.findFirst({ where: { id: chatId, agencyId }, include: { members: { include: { user: person } } } });
  const from = fromId ? chat?.members.find((m) => m.userId === fromId && !m.user.deactivatedAt)?.user : null;
  if (!chat || (fromId && !from)) return { ok: false, error: "You aren't in that chat" };
  if (chatKind(chat) === "direct" && chat.members.some((m) => m.user.deactivatedAt)) return { ok: false, error: "They can't sign in any more" };
  const m = await prisma.chatMessage.create({ data: { chatId, userId: from?.id ?? null, byName: from ? fullName(from) : ASSISTANT, body } });
  await prisma.chat.updateMany({ where: { id: chatId, lastAt: { lt: m.createdAt } }, data: { lastAt: m.createdAt } });
  // Someone who hasn't opened chat yet still finds what was said to everyone.
  if (chat.key === EVERYONE) {
    const office = await prisma.user.findMany({ where: { agencyId, deactivatedAt: null }, select: { id: true } });
    await join(chatId, office.map((u) => u.id), new Date(m.createdAt.getTime() - 1));
  }
  if (from) await markChatRead({ id: from.id, agencyId }, chatId, m.createdAt);
  return { ok: true, id: m.id };
}

/** Sends a message to one colleague. */
export async function messageColleague(user: Who, otherId: string, text: string): Promise<SendResult> {
  const chatId = await openDirect(user, otherId);
  return chatId ? sendMessage(user.agencyId, user.id, chatId, text) : { ok: false, error: "They aren't in Teamline" };
}
