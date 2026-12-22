import type { Tool } from "@/lib/ai";
import { accountsOf, canReadMail, inApp } from "@/lib/apps/store";
import { AppError, type AppProvider, type NewMail } from "@/lib/apps/types";
import { prisma } from "@/lib/db";
import { fileInfo, readFile } from "@/lib/files/store";
import { bool, date, id, idList, int, oneOf, optional, shape, str } from "@/lib/schema";
import { addDays, londonDay, londonTime } from "@/lib/time";

import { dayWords, done, refused, type Change, type OfficeCtx } from "../action";
import { at } from "./common";

// The person's own email and calendar in Google or Microsoft. Only offered to
// someone who has connected one, and only ever their own.

const account = optional(oneOf(["google", "microsoft"] as const, "Which account, if they've connected both"));
const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const addresses = (v: unknown) => String(v ?? "").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
/** Microsoft takes no more than this in one request, once it's coded for sending. */
const MOST_FILES = 2.5 * 1024 * 1024;

const who = (ctx: OfficeCtx) => (ctx.user.id ? { id: ctx.user.id, agencyId: ctx.agencyId } : null);
async function pick(ctx: OfficeCtx, wanted: unknown) {
  const me = who(ctx);
  const all = me ? await accountsOf(me) : [];
  return all.find((a) => a.provider === wanted) ?? (wanted ? undefined : all[0]);
}

async function using<T>(ctx: OfficeCtx, wanted: unknown, work: Parameters<typeof inApp<T>>[2]): Promise<T | { error: string }> {
  const a = await pick(ctx, wanted);
  if (!a) return { error: "That account isn't connected. They can connect it in Integrations." };
  return inApp(who(ctx)!, a.provider as AppProvider, work).catch((e) => {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  });
}

export const appReads: Record<string, Tool<OfficeCtx>> = {
  my_email: {
    description: "Search the person's own email inbox (Gmail or Outlook), newest first. Leave the query out for the latest.",
    input: shape({ query: optional(str("Words, a name or an address", 120)), take: optional(int("How many, default 10", 1, 25)), account }),
    run: (i, ctx) => using<unknown>(ctx, i.account, async (app, a) => (canReadMail(a) ? app.findMail(String(i.query ?? ""), Number(i.take ?? 10)) : { error: "This account is connected for sending only, so its email can't be read here." })),
  },
  read_email: {
    description: "Read one email in full.",
    input: shape({ mailId: str("Mail id from my_email", 400), account }),
    run: (i, ctx) => using<unknown>(ctx, i.account, async (app) => {
      const m = await app.readMail(String(i.mailId));
      return m ? { ...m, body: m.body.slice(0, 15_000) } : { error: "Not found" };
    }),
  },
  my_calendar: {
    description: "The person's own Google or Outlook calendar, apart from Tenurage's Calendar.",
    input: shape({ from: optional(date("First day, default today")), days: optional(int("How many days, default 7", 1, 62)), account }),
    run: async (i, ctx) => {
      const first = String(i.from ?? londonDay());
      const start = londonTime(first);
      if (!start) return { error: "That isn't a real day." };
      return using<unknown>(ctx, i.account, async (app) => (await app.appointments(start, londonTime(addDays(first, Number(i.days ?? 7)))!)).map((e) => ({ title: e.title, starts: e.allDay ? e.start.toISOString().slice(0, 10) : at(e.start), ends: e.allDay ? undefined : at(e.end), allDay: e.allDay || undefined, where: e.where, with: e.with })));
    },
  },
};

/** Who an email goes to and what's attached, checked, or what's wrong with it. */
async function letter(i: Record<string, unknown>, ctx: OfficeCtx) {
  const to = addresses(i.to);
  const cc = addresses(i.cc);
  const bad = [...to, ...cc].find((a) => !ADDRESS.test(a));
  if (!to.length || bad) return { error: bad ? `${bad} isn't an email address.` : "Say who it's to." };
  if (!i.replyToMailId && !i.subject) return { error: "It needs a subject." };
  const files = await Promise.all(((i.fileIds as string[] | undefined) ?? []).map((f) => fileInfo(ctx.agencyId, f)));
  if (files.some((f) => !f)) return { error: "One of those files isn't in Docs." };
  if (files.reduce((n, f) => n + f!.size, 0) > MOST_FILES) return { error: "Those files are too big to send by email." };
  return { to, cc, files: files.map((f) => f!) };
}

export const appChanges: Record<string, Change> = {
  send_email: {
    description: "Send an email from the person's own Gmail or Outlook, to anyone, or answer one they've had. Plain text; sign it off with their name. Files from Docs can go with it.",
    input: shape({ to: str("Email addresses, comma separated", 1000), cc: optional(str("Email addresses to copy in, comma separated", 1000)), subject: optional(str("The subject. Not needed for a reply", 200)), message: str("The whole email", 10_000), replyToMailId: optional(str("The mail id it answers", 400)), fileIds: optional(idList("Files from Docs to attach", 5)), account }),
    brief: "Sent an email from their own account",
    describe: async (i, ctx) => {
      const [a, l] = await Promise.all([pick(ctx, i.account), letter(i, ctx)]);
      if (!a || "error" in l) return null;
      return `${i.replyToMailId ? "reply by email" : "email"} from ${a.email} to ${l.to.join(", ")}${l.cc.length ? `, copying in ${l.cc.join(", ")}` : ""}${l.files.length ? `, with ${l.files.map((f) => f.name).join(", ")}` : ""}:\n\n${i.subject && !i.replyToMailId ? `Subject: ${i.subject}\n\n` : ""}${i.message}`;
    },
    run: async (i, ctx) => {
      const l = await letter(i, ctx);
      if ("error" in l) return refused(l.error!);
      const files: NewMail["files"] = [];
      for (const f of l.files) {
        const read = await readFile(ctx.agencyId, f.id);
        if (!read) return refused(`${f.name} couldn't be opened, so nothing was sent.`);
        files.push({ name: f.name, type: f.type, bytes: read.bytes });
      }
      const r = await using(ctx, i.account, async (app) => app.sendMail({ to: l.to, cc: l.cc, subject: String(i.subject ?? ""), body: String(i.message), replyTo: i.replyToMailId as string | undefined, files }));
      return r && "error" in r ? refused(`Not sent: ${r.error}`) : done("Sent.");
    },
  },
  add_to_my_calendar: {
    description: "Put an appointment in the person's own Google or Outlook calendar, and invite people to it by email if asked. For Tenurage's Calendar, use add_event.",
    input: shape({ title: str("What it is", 200), day: date("The day"), from: optional(str("Start time, HH:MM", 5)), to: optional(str("End time, HH:MM", 5)), allDay: optional(bool("All day, with no times")), where: optional(str("Where", 300)), notes: optional(str("Notes", 4000)), guests: optional(str("Email addresses to invite, comma separated", 1000)), account }),
    brief: "Added an appointment to their own calendar",
    describe: async (i, ctx) => {
      const a = await pick(ctx, i.account);
      const guests = addresses(i.guests);
      if (!a || !span(i) || guests.some((g) => !ADDRESS.test(g))) return null;
      return `add "${i.title}" to ${a.email}'s calendar on ${dayWords(i.day)}${i.allDay ? ", all day" : ` from ${i.from} to ${i.to}`}${i.where ? `, at ${i.where}` : ""}${guests.length ? `, and invite ${guests.join(", ")}` : ""}${i.notes ? ` (${i.notes})` : ""}`;
    },
    run: async (i, ctx) => {
      const when = span(i);
      if (!when) return refused("Choose a real day, with an end after the start.");
      const r = await using(ctx, i.account, async (app) => app.addAppointment({ title: String(i.title), ...when, allDay: !!i.allDay, where: i.where as string | undefined, notes: i.notes as string | undefined, guests: addresses(i.guests) }));
      return r && "error" in r ? refused(`Not added: ${r.error}`) : done("It's in your calendar.");
    },
  },
};

function span(i: Record<string, unknown>): { start: Date; end: Date } | null {
  const start = londonTime(String(i.day), i.allDay ? "00:00" : String(i.from));
  const end = i.allDay ? start && new Date(start.getTime() + 86_400_000) : londonTime(String(i.day), String(i.to));
  return start && end && end > start ? { start, end } : null;
}

const NAMES = new Set([...Object.keys(appReads), ...Object.keys(appChanges)]);

/** Leaves the email and calendar tools out for anyone who hasn't connected an account. */
export async function withApps<T>(ctx: OfficeCtx, tools: Record<string, T>): Promise<Record<string, T>> {
  const connected = ctx.user.id && (await prisma.appAccount.count({ where: { userId: ctx.user.id, agencyId: ctx.agencyId } }));
  return connected ? tools : Object.fromEntries(Object.entries(tools).filter(([name]) => !NAMES.has(name)));
}
