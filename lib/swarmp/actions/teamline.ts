import type { Tool } from "@/lib/ai";
import { id, oneOf, optional, shape, str } from "@/lib/schema";
import { chatsFor, MAX_CHAT_MESSAGE, messageColleague, readChat, sendMessage } from "@/lib/teamline/chat";
import { finishItem, passItem, reopenItem, takeItem } from "@/lib/teamline/handle";
import { inboxFor, sendToInbox, type InboxView } from "@/lib/teamline/inbox";
import { prisma } from "@/lib/db";

import { done, refused, type Change, type OfficeCtx } from "../action";
import { at, memberName } from "./common";

// Teamline's inbox and chat. Chats are private, so these only ever open the
// ones the person asking is in, and a message goes in their name once they've
// approved it.

const who = (ctx: OfficeCtx) => (ctx.user.id ? { id: ctx.user.id, agencyId: ctx.agencyId } : null);
const NOBODY = "Someone has to be signed in for that.";
const item = (ctx: OfficeCtx, itemId: unknown) => prisma.inboxItem.findFirst({ where: { id: String(itemId), agencyId: ctx.agencyId }, select: { title: true, href: true } });

export const teamlineReads: Record<string, Tool<OfficeCtx>> = {
  inbox: {
    description: "The Teamline inbox: what needs a person. mine (default), free (nobody has it), all, or done.",
    input: shape({ view: optional(oneOf(["mine", "free", "all", "done"] as const, "Which")) }),
    run: async ({ view }, ctx) => {
      const me = who(ctx);
      if (!me) return { error: NOBODY };
      return (await inboxFor(me, (view ?? "mine") as InboxView)).slice(0, 40).map((i) => ({ itemId: i.id, kind: i.kind, title: i.title, detail: i.body, urgent: i.urgent, sent: at(i.sentAt), page: i.href, with: i.user ? `${i.user.firstName} ${i.user.lastName}` : null }));
    },
  },
  team_chats: {
    description: "The Teamline chats the person you're working with is in, with what's new.",
    input: shape({}),
    run: async (_i, ctx) => {
      const me = who(ctx);
      if (!me) return { error: NOBODY };
      return (await chatsFor(me)).slice(0, 40).map(({ id: chatId, ...c }) => ({ chatId, ...c }));
    },
  },
  team_chat: {
    description: "The latest messages in one of their Teamline chats.",
    input: shape({ chatId: id("Chat id from team_chats") }),
    run: async ({ chatId }, ctx) => {
      const me = who(ctx);
      const c = me && (await readChat(me, String(chatId), 40));
      return c ?? { error: "Not found" };
    },
  },
};

export const teamlineChanges: Record<string, Change> = {
  message_colleague: {
    description: "Send a Teamline chat message to a colleague, in the name of the person you're working with.",
    input: shape({ userId: id("The colleague's user id"), message: str("The message", MAX_CHAT_MESSAGE) }),
    brief: "Sent a Teamline message",
    describe: async (i, ctx) => {
      const name = await memberName(ctx.agencyId, i.userId);
      return name && ctx.user.id && i.userId !== ctx.user.id ? `message ${name} in Teamline: "${i.message}"` : null;
    },
    run: async (i, ctx) => {
      const me = who(ctx);
      if (!me) return refused(NOBODY);
      const r = await messageColleague(me, String(i.userId), String(i.message));
      return r.ok ? done("Sent.", undefined, "/teamline/chat") : refused(r.error);
    },
  },
  message_team_chat: {
    description: "Send a message to one of their group chats, or the whole office's chat, in their name.",
    input: shape({ chatId: id("Chat id from team_chats"), message: str("The message", MAX_CHAT_MESSAGE) }),
    brief: "Sent a Teamline message",
    describe: async (i, ctx) => {
      const me = who(ctx);
      const chat = me && (await chatsFor(me)).find((c) => c.id === i.chatId);
      return chat ? `send to ${chat.title} in Teamline: "${i.message}"` : null;
    },
    run: async (i, ctx) => {
      if (!ctx.user.id) return refused(NOBODY);
      const r = await sendMessage(ctx.agencyId, ctx.user.id, String(i.chatId), String(i.message));
      return r.ok ? done("Sent.", undefined, `/teamline/chat/${i.chatId}`) : refused(r.error);
    },
  },
  give_task: {
    description: "Put something to do in the Teamline inbox, for one person or whoever's free.",
    input: shape({ title: str("What to do", 160), details: optional(str("More about it", 1000)), userId: optional(id("Who it's for; leave out for whoever's free")), urgent: optional(oneOf(["yes", "no"] as const, "Is it urgent")) }),
    describe: async (i, ctx) => {
      const name = await memberName(ctx.agencyId, i.userId);
      return i.userId && !name ? null : `put "${i.title}" in the Teamline inbox for ${name ?? "whoever's free"}${i.urgent === "yes" ? ", marked urgent" : ""}${i.details ? ` (${i.details})` : ""}`;
    },
    run: async (i, ctx) => {
      const r = await sendToInbox(ctx.agencyId, { from: "swarmp", kind: "task", title: String(i.title), body: i.details as string | undefined, urgent: i.urgent === "yes", userId: i.userId as string | undefined, sentById: ctx.user.id ?? undefined });
      return r ? done("It's in the inbox.", r.id, "/teamline/inbox") : refused("It couldn't be added.");
    },
  },
  move_inbox_item: {
    description: "Take something in the Teamline inbox, pass it to someone, give it back to whoever's free, mark it done, or open it again. Marking an enquiry done closes it in Reception.",
    input: shape({ itemId: id("Item id from inbox"), to: oneOf(["take", "pass", "free", "done", "reopen"] as const, "What to do with it"), userId: optional(id("Who to pass it to")) }),
    describe: async (i, ctx) => {
      const [it, name] = await Promise.all([item(ctx, i.itemId), memberName(ctx.agencyId, i.userId)]);
      if (!it || (i.to === "pass" && !name)) return null;
      return { take: `take "${it.title}" from the inbox`, pass: `pass "${it.title}" to ${name}`, free: `give "${it.title}" back to whoever's free`, done: `mark "${it.title}" as done`, reopen: `open "${it.title}" again` }[String(i.to)] ?? null;
    },
    run: async (i, ctx) => {
      const me = who(ctx);
      if (!me) return refused(NOBODY);
      const itemId = String(i.itemId);
      if (i.to === "pass" && !i.userId) return refused("Say who to pass it to.");
      const ok = await { take: () => takeItem(me, itemId), pass: () => passItem(me, itemId, String(i.userId)), free: () => passItem(me, itemId, null), done: () => finishItem(me, itemId), reopen: () => reopenItem(me, itemId) }[i.to as "take"]();
      return ok ? done("Done.", itemId, "/teamline/inbox") : refused("Someone has already dealt with it.");
    },
  },
};
