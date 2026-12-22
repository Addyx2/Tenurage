import type { Tool } from "@/lib/ai";
import { calendarItems } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { deleteEvent, saveEvent } from "@/lib/events";
import { bool, date, id, int, optional, shape, str } from "@/lib/schema";
import { addDays, londonDay, londonTime, TZ } from "@/lib/time";

import { asValues, details, dayWords, done, over, refused, type Change, type OfficeCtx } from "../action";
import { addressOf, at, memberName, partnerName } from "./common";

const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const about = { propertyId: optional(id("The property it's about")), partnerId: optional(id("The partner it's with")), userId: optional(id("Who in Teamline it's for; leave out for the whole office")), notes: optional(str("Notes", 2000)) };
const page = (startAt: Date) => `/calendar?day=${londonDay(startAt)}`;

async function links(i: Record<string, unknown>, agencyId: string): Promise<string | null> {
  const [address, partner, member] = await Promise.all([addressOf(agencyId, i.propertyId), partnerName(agencyId, i.partnerId), memberName(agencyId, i.userId)]);
  if ((i.propertyId && !address) || (i.partnerId && !partner) || (i.userId && !member)) return null;
  return [address && `at ${address}`, partner && `with ${partner}`, member && `for ${member}`].filter(Boolean).join(" ");
}

export const calendarReads: Record<string, Tool<OfficeCtx>> = {
  calendar: {
    description: "Everything in the Calendar from a day on: viewings, appointments, repair visits, and compliance, legal and offer deadlines.",
    input: shape({ from: optional(date("First day, default today")), days: optional(int("How many days, default 7", 1, 62)) }),
    run: async ({ from, days }, ctx) => {
      const first = String(from ?? londonDay());
      const start = londonTime(first);
      if (!start) return { error: "That isn't a real day." };
      const items = await calendarItems(ctx.agencyId, start, londonTime(addDays(first, Number(days ?? 7)))!);
      return { total: items.length, items: items.slice(0, 80).map((i) => ({ when: i.allDay ? londonDay(i.at) : at(i.at), kind: i.kind, title: i.title, detail: i.detail, ...(i.kind === "event" ? { eventId: i.key.replace("event-", "") } : {}) })) };
    },
  },
};

export const calendarChanges: Record<string, Change> = {
  add_event: {
    description: "Put an appointment in Tenurage's Calendar: a valuation, a meeting, an inspection. Viewings and repair visits have their own actions.",
    input: shape({ title: str("What it is", 120), day: date("The day"), from: optional(str("Start time, HH:MM", 5)), to: optional(str("End time, HH:MM", 5)), allDay: optional(bool("All day, with no times")), ...about }),
    logged: true,
    describe: async (i, ctx) => {
      const where = await links(i, ctx.agencyId);
      return where === null ? null : `add "${i.title}" to the Calendar on ${dayWords(i.day)}${i.allDay ? ", all day" : ` from ${i.from} to ${i.to}`}${where ? ` ${where}` : ""}${i.notes ? ` (${i.notes})` : ""}`;
    },
    run: async (i, ctx) => {
      const r = await saveEvent(ctx.user, asValues(i));
      return r.ok ? done("It's in the Calendar.", r.id, page(r.event.startAt)) : refused(r.error);
    },
  },
  update_event: {
    description: "Change or move an appointment in the Calendar. Give only what changes.",
    input: shape({ eventId: id("Appointment id from calendar"), title: optional(str("What it is", 120)), day: optional(date("The day")), from: optional(str("Start time, HH:MM", 5)), to: optional(str("End time, HH:MM", 5)), ...about }),
    logged: true,
    describe: async (i, ctx) => {
      const [e, where] = await Promise.all([prisma.calendarEvent.findFirst({ where: { id: String(i.eventId), agencyId: ctx.agencyId } }), links(i, ctx.agencyId)]);
      return e && where !== null ? `change "${e.title}" on ${at(e.startAt)} (${[details(i), where].filter(Boolean).join("; ")})` : null;
    },
    run: async ({ eventId, ...i }, ctx) => {
      const e = await prisma.calendarEvent.findFirst({ where: { id: String(eventId), agencyId: ctx.agencyId } });
      if (!e) return refused("That appointment isn't there any more.");
      const timed = !!(i.from || i.to);
      const now = { recordId: e.id, title: e.title, day: londonDay(e.startAt), ...(e.allDay && !timed ? { allDay: "on" } : { from: e.allDay ? "" : hm.format(e.startAt), to: e.allDay ? "" : hm.format(e.endAt) }), notes: e.notes, propertyId: e.propertyId ?? "", partnerId: e.partnerId ?? "", userId: e.userId ?? "" };
      const r = await saveEvent(ctx.user, over(now as Record<string, string>, i));
      return r.ok ? done("Changed.", r.id, page(r.event.startAt)) : refused(r.error);
    },
  },
  delete_event: {
    description: "Take an appointment out of the Calendar.",
    input: shape({ eventId: id("Appointment id from calendar") }),
    logged: true,
    describe: async (i, ctx) => {
      const e = await prisma.calendarEvent.findFirst({ where: { id: String(i.eventId), agencyId: ctx.agencyId } });
      return e && `delete "${e.title}" on ${at(e.startAt)}`;
    },
    run: async (i, ctx) => {
      const r = await deleteEvent(ctx.user, String(i.eventId));
      return r.ok ? done("Deleted.") : refused(r.error);
    },
  },
};
