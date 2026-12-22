import { cache } from "react";

import { prisma } from "@/lib/db";

import { unreadMessages } from "./chat";
import { inboxCounts } from "./inbox";

/** What's waiting for someone in Teamline, once per request, and a stamp that changes whenever any of it does. */
export const teamlinePulse = cache(async (id: string, agencyId: string) => {
  const user = { id, agencyId };
  const [inbox, unread, last, moved] = await Promise.all([
    inboxCounts(user),
    unreadMessages(user),
    prisma.chat.aggregate({ where: { agencyId, members: { some: { userId: id } } }, _max: { lastAt: true } }),
    prisma.inboxItem.aggregate({ where: { agencyId }, _max: { sentAt: true, doneAt: true } }),
  ]);
  return {
    ...inbox,
    unread,
    /** New to them, or waiting for someone to take it. */
    waiting: inbox.fresh + inbox.free + unread,
    stamp: [inbox.mine, inbox.fresh, inbox.free, unread, last._max.lastAt?.getTime() ?? 0, moved._max.sentAt?.getTime() ?? 0, moved._max.doneAt?.getTime() ?? 0].join("."),
  };
});
