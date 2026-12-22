import type { Tool } from "@/lib/ai";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { giveToTeam, receiveEnquiry, sourceLabel, textReply, type Source } from "@/lib/reception/enquiries";
import { setAuto, startTalking, talk } from "@/lib/reception/auto";
import { bool, id, oneOf, optional, shape, str } from "@/lib/schema";
import { closeInbox, enquiryKey } from "@/lib/teamline/inbox";

import { done, refused, type Change, type OfficeCtx } from "../action";
import { at, memberName } from "./common";

const sources = ["phone", "email", "walk_in", "website", "rightmove", "zoopla", "other"] as const;
const href = (x: string) => `/reception/${x}`;
const short = (s: string) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);
const line = async (agencyId: string, enquiryId: unknown) => {
  const e = await prisma.enquiry.findFirst({ where: { id: String(enquiryId), agencyId } });
  return e && `${e.name || (e.phone && displayPhone(e.phone)) || e.email || "someone"}'s enquiry ("${short(e.message)}")`;
};

export const receptionReads: Record<string, Tool<OfficeCtx>> = {
  enquiries: {
    description: "Enquiries in Reception: NEW ones waiting, with Swarmp (AI), with Teamline (TEAM), or DONE. Everything still open by default.",
    input: shape({ status: optional(oneOf(["NEW", "AI", "TEAM", "DONE"] as const, "Only these")) }),
    run: async ({ status }, ctx) => {
      const rows = await prisma.enquiry.findMany({ where: { agencyId: ctx.agencyId, status: status ? String(status) : { not: "DONE" } }, include: { assignee: { select: { firstName: true } }, property: { select: { address: true } } }, orderBy: { createdAt: "desc" }, take: 40 });
      return rows.map((e) => ({ enquiryId: e.id, from: e.name || (e.phone && displayPhone(e.phone)) || e.email, when: at(e.createdAt), cameBy: sourceLabel(e.source), about: e.kind, urgent: e.urgent, status: e.status, with: e.assignee?.firstName, property: e.property?.address, theyWrote: short(e.message) }));
    },
  },
  enquiry: {
    description: "One enquiry in full: what they wrote, how to reach them, and any reply.",
    input: shape({ enquiryId: id("Enquiry id") }),
    run: async ({ enquiryId }, ctx) => {
      const e = await prisma.enquiry.findFirst({ where: { id: String(enquiryId), agencyId: ctx.agencyId }, include: { assignee: true, property: true } });
      if (!e) return { error: "Not found" };
      return { from: e.name, phone: e.phone && displayPhone(e.phone), email: e.email, when: at(e.createdAt), cameBy: sourceLabel(e.source), about: e.kind, urgent: e.urgent, status: e.status, with: e.assignee && `${e.assignee.firstName} ${e.assignee.lastName}`, applicantId: e.applicantId, propertyId: e.propertyId, property: e.property?.address, theyWrote: e.message, draftReply: e.draft, reply: e.reply };
    },
  },
};

export const receptionChanges: Record<string, Change> = {
  add_enquiry: {
    description: "Add an enquiry someone made another way, such as a phone call or an email, to Reception.",
    input: shape({ source: oneOf(sources, "How it came in"), message: str("What they said", 4000), name: optional(str("Their name", 120)), phone: optional(str("Their phone number", 30)), email: optional(str("Their email", 120)) }),
    describe: async (i) => `add an enquiry from ${i.name ?? i.phone ?? i.email ?? "someone"} to Reception: "${i.message}"`,
    run: async (i, ctx) => {
      const e = await receiveEnquiry(ctx.agencyId, { source: i.source as Source, message: String(i.message), name: i.name as string | undefined, phone: i.phone as string | undefined, email: i.email as string | undefined });
      return done("It's in Reception.", e.id, href(e.id));
    },
  },
  assign_enquiry: {
    description: "Give an open enquiry to Teamline: to one person, or whoever's free.",
    input: shape({ enquiryId: id("Enquiry id"), userId: optional(id("Who in Teamline; leave out for whoever's free")) }),
    describe: async (i, ctx) => {
      const [what, who] = await Promise.all([line(ctx.agencyId, i.enquiryId), memberName(ctx.agencyId, i.userId)]);
      return what && (!i.userId || who) ? `give ${what} to ${who ?? "whoever's free in Teamline"}` : null;
    },
    run: async (i, ctx) => ((await giveToTeam(ctx.agencyId, String(i.enquiryId), i.userId ? String(i.userId) : null, ctx.user.id ?? "")) ? done("Handed over.", String(i.enquiryId), href(String(i.enquiryId))) : refused("That enquiry has already moved on.")),
  },
  set_auto_swarmp: {
    description: "Turn Auto-Swarmp in Reception on or off. On, Swarmp texts people back and books them in by itself, starting with what's waiting. Off, it only drafts replies.",
    input: shape({ on: bool("True for on") }),
    describe: async (i) => (i.on ? "turn Auto-Swarmp on, so enquiries, including those waiting, are answered by text and booked in without anyone approving each one" : "turn Auto-Swarmp off, so someone approves each reply"),
    run: async (i, ctx) => {
      const work: (() => Promise<unknown>)[] = [];
      if (!(await setAuto(ctx.agencyId, !!i.on, (w) => void work.push(w)))) return refused(`It's already ${i.on ? "on" : "off"}, or Swarmp Push isn't set up yet.`);
      await Promise.all(work.map((w) => w()));
      return done(`Auto-Swarmp is ${i.on ? "on" : "off"}.`, undefined, "/reception");
    },
  },
  have_swarmp_answer: {
    description: "Have Swarmp Push text the person behind an enquiry and see it through: answer questions, book a viewing, a repair visit or an appointment.",
    input: shape({ enquiryId: id("Enquiry id") }),
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.enquiryId);
      return what && `have Swarmp Push text them and deal with ${what}`;
    },
    run: async (i, ctx) => {
      const enquiryId = String(i.enquiryId);
      if (!(await startTalking(ctx.agencyId, enquiryId))) return refused("Swarmp can't text them, or it has already moved on.");
      await talk(enquiryId);
      return done("Swarmp is dealing with it.", enquiryId, href(enquiryId));
    },
  },
  reply_to_enquiry: {
    description: "Text a reply to an enquiry and close it. Only works when they left a mobile number.",
    input: shape({ enquiryId: id("Enquiry id"), message: str("The reply", 600) }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.enquiryId);
      return what && `text a reply to ${what}: "${i.message}"`;
    },
    run: async (i, ctx) => {
      const r = await textReply(ctx.agencyId, String(i.enquiryId), String(i.message));
      if (!r.sent) return refused(`Not sent: ${r.reason}.`);
      await recordAudit(ctx.user, { action: "enquiry.reply", summary: "Texted a reply to an enquiry", targetType: "enquiry", targetId: String(i.enquiryId) });
      return done("Sent, and the enquiry is closed.", String(i.enquiryId), href(String(i.enquiryId)));
    },
  },
  close_enquiry: {
    description: "Mark an enquiry as dealt with.",
    input: shape({ enquiryId: id("Enquiry id") }),
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.enquiryId);
      return what && `mark ${what} as dealt with`;
    },
    run: async (i, ctx) => {
      const r = await prisma.enquiry.updateMany({ where: { id: String(i.enquiryId), agencyId: ctx.agencyId, status: { not: "DONE" } }, data: { status: "DONE", doneAt: new Date(), nextAt: null } });
      if (!r.count) return refused("It's already closed.");
      await closeInbox(ctx.agencyId, enquiryKey(String(i.enquiryId)), ctx.user.id ?? undefined);
      return done("Closed.");
    },
  },
};
