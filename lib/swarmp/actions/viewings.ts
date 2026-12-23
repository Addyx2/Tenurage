import type { Tool } from "@/lib/ai";
import { prisma } from "@/lib/db";
import { slotLabel, startCampaign, stopCampaign } from "@/lib/linkbot/campaign";
import { textApplicant } from "@/lib/linkbot/sms";
import { openSlots } from "@/lib/properties";
import { bool, date, id, int, oneOf, optional, shape, str } from "@/lib/schema";
import { addDays, londonDay, londonDayRange, londonTime } from "@/lib/time";
import { bookAtFor, bookFor, cancelFor, moveFor, type Booking } from "@/lib/viewings";

import { dayWords, done, refused, type Change, type OfficeCtx, type Outcome } from "../action";
import { addressOf, applicantName } from "./common";

const HM = /^\d{1,2}:\d{2}$/;
const line = (agencyId: string, viewingId: unknown) => prisma.viewing.findFirst({ where: { id: String(viewingId), agencyId }, include: { property: { select: { address: true } }, applicant: { select: { firstName: true, lastName: true } } } });
const tellThem = optional(bool("Also text them about it. Leave out to only change the booking"));

/** What happened to a booking, and the text to the applicant if one was asked for. */
async function told(r: Booking, ctx: OfficeCtx, text: unknown, message: (b: Extract<Booking, { ok: true }>) => string, said: string): Promise<Outcome> {
  if (!r.ok) return refused(r.error);
  let sent = "";
  if (text && r.applicant) {
    const { name } = await prisma.agency.findUniqueOrThrow({ where: { id: ctx.agencyId }, select: { name: true } });
    const t = await textApplicant(ctx.agencyId, r.applicant.id, `${name}: ${message(r)}`);
    sent = t.sent ? ` ${r.applicant.firstName} has been texted.` : ` ${r.applicant.firstName} wasn't texted: ${t.reason}.`;
  }
  return done(`${said} ${r.applicant ? `${r.applicant.firstName} ${r.applicant.lastName}, ` : ""}${r.address}, ${r.when}.${sent}`, r.viewingId);
}

export const viewingReads: Record<string, Tool<OfficeCtx>> = {
  viewings: {
    description: "Viewings on a day (default today), or the next 7 days if no day is given: booked ones and open slots, with their ids.",
    input: shape({ day: optional(date("The day")) }),
    run: async ({ day }, ctx) => {
      const first = day ? String(day) : londonDay();
      const from = londonTime(first) ?? londonDayRange().from;
      const to = londonTime(addDays(londonDay(from), day ? 1 : 7))!;
      const v = await prisma.viewing.findMany({ where: { agencyId: ctx.agencyId, startAt: { gte: from, lt: to }, status: { in: ["BOOKED", "OPEN"] } }, include: { property: true, applicant: true }, orderBy: { startAt: "asc" }, take: 40 });
      return v.map((x) => ({ viewingId: x.id, when: slotLabel(x.startAt), address: x.property.address, status: x.status, who: x.applicant ? `${x.applicant.firstName} ${x.applicant.lastName}` : null }));
    },
  },
};

export const viewingChanges: Record<string, Change> = {
  fill_viewings: {
    description: "Have Swarmp Push text matched applicants about a property's open viewing slots until they're booked. Only those who asked about that home or agreed to marketing texts.",
    input: shape({ propertyId: id("Property id") }),
    describe: async ({ propertyId }, ctx) => {
      const address = await addressOf(ctx.agencyId, propertyId);
      return address && `fill the viewings at ${address}`;
    },
    run: async ({ propertyId }, ctx) => {
      const r = await startCampaign(ctx.agencyId, String(propertyId), ctx.user.id);
      if (!r.ok) return refused(r.error);
      return done(r.startsAt ? `Swarmp Push starts texting at ${slotLabel(r.startsAt)}.` : `Swarmp Push is on it: invited ${r.invited} applicant${r.invited === 1 ? "" : "s"} so far.`);
    },
  },
  stop_filling: {
    description: "Stop Swarmp Push inviting applicants to a property's viewings.",
    input: shape({ propertyId: id("Property id") }),
    describe: async ({ propertyId }, ctx) => {
      const address = await addressOf(ctx.agencyId, propertyId);
      return address && `stop filling the viewings at ${address}`;
    },
    run: async ({ propertyId }, ctx) => {
      const c = await prisma.viewingCampaign.findFirst({ where: { agencyId: ctx.agencyId, propertyId: String(propertyId), status: "RUNNING" } });
      if (!c) return refused("Swarmp Push wasn't filling it.");
      await stopCampaign(ctx.agencyId, c.id);
      return done("Stopped.");
    },
  },
  add_slots: {
    description: "Open viewing slots at a property: a number of back-to-back slots from a start time.",
    input: shape({ propertyId: id("Property id"), day: date("The day"), time: str("Start time, HH:MM", 5), count: int("How many slots", 1, 12), minutes: int("Minutes each", 10, 120) }),
    describe: async (i, ctx) => {
      const address = await addressOf(ctx.agencyId, i.propertyId);
      return address && HM.test(String(i.time)) ? `open ${i.count} viewing slot${Number(i.count) === 1 ? "" : "s"} of ${i.minutes} minutes at ${address} from ${i.time} on ${dayWords(i.day)}` : null;
    },
    run: async (i, ctx) => {
      const r = await openSlots(ctx.agencyId, String(i.propertyId), String(i.day), String(i.time), Number(i.count), Number(i.minutes));
      return r.ok ? done(`Opened ${r.opened} slot${r.opened === 1 ? "" : "s"}.`, undefined, `/properties/${i.propertyId}#viewings`) : refused(r.error);
    },
  },
  book_viewing: {
    description: "Book an applicant into an open viewing slot. Get viewingId from property or viewings; if nothing's open at the time they want, use book_viewing_at.",
    input: shape({ viewingId: id("The open slot's viewing id"), applicantId: id("Applicant id"), textThem: tellThem }),
    logged: true,
    describe: async (i, ctx) => {
      const [v, who] = await Promise.all([line(ctx.agencyId, i.viewingId), applicantName(ctx.agencyId, i.applicantId)]);
      return v && who ? `book ${who} to view ${v.property.address} on ${slotLabel(v.startAt)}${i.textThem ? " and text them" : ""}` : null;
    },
    run: async (i, ctx) => told(await bookFor(ctx.user, String(i.viewingId), String(i.applicantId)), ctx, i.textThem, (b) => `your viewing at ${b.address} is booked for ${b.when}. Reply if you can't make it.`, "Booked"),
  },
  book_viewing_at: {
    description: "Book an applicant to view a property at any time, when there's no open slot then.",
    input: shape({ propertyId: id("Property id"), applicantId: id("Applicant id"), day: date("The day"), time: str("Start time, HH:MM", 5), minutes: optional(int("How long, default 30", 10, 120)), textThem: tellThem }),
    logged: true,
    describe: async (i, ctx) => {
      const [address, who] = await Promise.all([addressOf(ctx.agencyId, i.propertyId), applicantName(ctx.agencyId, i.applicantId)]);
      const start = londonTime(String(i.day), String(i.time));
      return address && who && start ? `book ${who} to view ${address} on ${slotLabel(start)}${i.textThem ? " and text them" : ""}` : null;
    },
    run: async (i, ctx) => {
      const start = londonTime(String(i.day), String(i.time));
      if (!start) return refused("That isn't a real day and time.");
      const r = await bookAtFor(ctx.user, String(i.propertyId), String(i.applicantId), start, new Date(start.getTime() + Number(i.minutes ?? 30) * 60_000));
      return told(r, ctx, i.textThem, (b) => `your viewing at ${b.address} is booked for ${b.when}. Reply if you can't make it.`, "Booked");
    },
  },
  move_viewing: {
    description: "Move a booked viewing to another open slot at the same property.",
    input: shape({ viewingId: id("The booked viewing's id"), toViewingId: id("The open slot's viewing id"), textThem: tellThem }),
    logged: true,
    describe: async (i, ctx) => {
      const [v, to] = await Promise.all([line(ctx.agencyId, i.viewingId), line(ctx.agencyId, i.toViewingId)]);
      return v?.applicant && to ? `move ${v.applicant.firstName} ${v.applicant.lastName}'s viewing of ${v.property.address} from ${slotLabel(v.startAt)} to ${slotLabel(to.startAt)}${i.textThem ? " and text them" : ""}` : null;
    },
    run: async (i, ctx) => told(await moveFor(ctx.user, String(i.viewingId), String(i.toViewingId)), ctx, i.textThem, (b) => `your viewing at ${b.address} has moved to ${b.when}. Reply if you can't make it.`, "Moved"),
  },
  cancel_viewing: {
    description: "Cancel a booked viewing. The slot opens again.",
    input: shape({ viewingId: id("The booked viewing's id"), textThem: tellThem }),
    logged: true,
    describe: async (i, ctx) => {
      const v = await line(ctx.agencyId, i.viewingId);
      return v ? `cancel ${v.applicant ? `${v.applicant.firstName} ${v.applicant.lastName}'s` : "the"} viewing of ${v.property.address} on ${slotLabel(v.startAt)}${i.textThem ? " and text them" : ""}` : null;
    },
    run: async (i, ctx) => told(await cancelFor(ctx.user, String(i.viewingId)), ctx, i.textThem, (b) => `sorry, your viewing at ${b.address} on ${b.when} is cancelled. We'll be in touch about another time.`, "Cancelled"),
  },
  mark_viewing: {
    description: "Record that a booked viewing happened, or that they didn't turn up.",
    input: shape({ viewingId: id("Viewing id"), status: oneOf(["DONE", "NO_SHOW"] as const, "What happened") }),
    describe: async (i, ctx) => {
      const v = await line(ctx.agencyId, i.viewingId);
      return v ? `mark the viewing of ${v.property.address} on ${slotLabel(v.startAt)} as ${i.status === "DONE" ? "done" : "a no-show"}` : null;
    },
    run: async (i, ctx) => {
      const r = await prisma.viewing.updateMany({ where: { id: String(i.viewingId), agencyId: ctx.agencyId, status: "BOOKED" }, data: { status: String(i.status) } });
      return r.count ? done("Marked.") : refused("That viewing isn't booked any more.");
    },
  },
};
