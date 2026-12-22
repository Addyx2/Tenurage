import { prisma } from "@/lib/db";
import { giveToTeam } from "@/lib/reception/enquiries";

import { tellByEmail } from "./inbox";

// Taking, passing on and finishing what's in the inbox. When the item is an
// enquiry or a repair, who has it changes there too, so they always agree.

interface Who {
  id: string;
  agencyId: string;
}

const assignRepair = (id: string, userId: string | null) => prisma.repair.updateMany({ where: { id, status: "OPEN" }, data: { assigneeId: userId } });

/** Takes something nobody has. False when someone else got there first. */
export async function takeItem(user: Who, id: string): Promise<boolean> {
  const now = new Date();
  const { count } = await prisma.inboxItem.updateMany({ where: { id, agencyId: user.agencyId, userId: null, doneAt: null }, data: { userId: user.id, readAt: now, sentAt: now } });
  if (!count) return false;
  const { enquiryId, repairId } = await prisma.inboxItem.findUniqueOrThrow({ where: { id }, select: { enquiryId: true, repairId: true } });
  if (enquiryId) await prisma.enquiry.updateMany({ where: { id: enquiryId, status: "TEAM" }, data: { assigneeId: user.id } });
  if (repairId) await assignRepair(repairId, user.id);
  return true;
}

/** Gives an open item to someone else, or back to whoever's free. */
export async function passItem(user: Who, id: string, toUserId: string | null): Promise<boolean> {
  const item = await prisma.inboxItem.findFirst({ where: { id, agencyId: user.agencyId, doneAt: null } });
  if (!item) return false;
  if (item.enquiryId) return giveToTeam(user.agencyId, item.enquiryId, toUserId, user.id);
  const to = toUserId ? await prisma.user.findFirst({ where: { id: toUserId, agencyId: user.agencyId, deactivatedAt: null } }) : null;
  if (toUserId && !to) return false;
  if (item.userId === (to?.id ?? null)) return true;
  const now = new Date();
  const { count } = await prisma.inboxItem.updateMany({ where: { id, doneAt: null }, data: { userId: to?.id ?? null, sentById: user.id, sentAt: now, readAt: to?.id === user.id ? now : null } });
  if (count && item.repairId) await assignRepair(item.repairId, to?.id ?? null);
  if (count && to && to.id !== user.id) await tellByEmail(to.email, item);
  return count > 0;
}

/** Marks it done. An enquiry is closed in Reception too; a repair stays open until it's closed in Maintenance. */
export async function finishItem(user: Who, id: string): Promise<boolean> {
  const item = await prisma.inboxItem.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!item) return false;
  const now = new Date();
  const { count } = await prisma.inboxItem.updateMany({ where: { id, doneAt: null }, data: { doneAt: now, doneById: user.id } });
  if (count && item.enquiryId) await prisma.enquiry.updateMany({ where: { id: item.enquiryId, status: { not: "DONE" } }, data: { status: "DONE", doneAt: now } });
  return count > 0;
}

/** Opens it again, with whoever pressed it. */
export async function reopenItem(user: Who, id: string): Promise<boolean> {
  const item = await prisma.inboxItem.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!item) return false;
  const now = new Date();
  const { count } = await prisma.inboxItem.updateMany({ where: { id, doneAt: { not: null } }, data: { doneAt: null, doneById: null, userId: user.id, readAt: now, sentAt: now } });
  if (count && item.enquiryId) await prisma.enquiry.updateMany({ where: { id: item.enquiryId }, data: { status: "TEAM", doneAt: null, assigneeId: user.id } });
  return count > 0;
}
