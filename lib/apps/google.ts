import { addDays, londonDay, TZ } from "@/lib/time";

import { htmlText, toMime } from "./mime";
import { call } from "./oauth";
import { AppError, type AppClient, type MailLine } from "./types";

const MAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const CALENDAR = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

interface Piece {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: Piece[];
}
interface Message {
  id: string;
  threadId: string;
  snippet?: string;
  internalDate?: string;
  payload?: Piece;
}

const header = (m: Message, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
const line = (m: Message): MailLine => ({ mailId: m.id, from: header(m, "from"), subject: header(m, "subject"), when: new Date(Number(m.internalDate ?? 0)).toISOString(), preview: htmlText(m.snippet ?? "") });
const all = (p: Piece | undefined): Piece[] => (p ? [p, ...(p.parts ?? []).flatMap(all)] : []);
const words = (p: Piece | undefined) => Buffer.from(p?.body?.data ?? "", "base64url").toString("utf8");

export function google(access: string): AppClient {
  const get = (url: string) => call("google", access, url);
  const message = (id: string, query: string) => get(`${MAIL}/messages/${encodeURIComponent(id)}?${query}`) as Promise<Message | null>;
  return {
    async findMail(query, take) {
      const list = (await get(`${MAIL}/messages?${new URLSearchParams({ q: query, maxResults: String(take) })}`)) as { messages?: { id: string }[] } | null;
      const found = await Promise.all((list?.messages ?? []).map((m) => message(m.id, "format=metadata&metadataHeaders=From&metadataHeaders=Subject")));
      return found.flatMap((m) => (m ? [line(m)] : []));
    },
    async readMail(id) {
      const m = await message(id, "format=full");
      if (!m) return null;
      const pieces = all(m.payload);
      const plain = pieces.find((p) => p.mimeType === "text/plain" && p.body?.data && !p.filename);
      const html = pieces.find((p) => p.mimeType === "text/html" && p.body?.data && !p.filename);
      return { ...line(m), to: header(m, "to"), body: plain ? words(plain) : htmlText(words(html)), attachments: pieces.flatMap((p) => p.filename || []) };
    },
    async sendMail(mail) {
      if (!mail.replyTo) {
        await call("google", access, `${MAIL}/messages/send`, { method: "POST", json: { raw: Buffer.from(toMime(mail)).toString("base64url") } });
        return;
      }
      const m = await message(mail.replyTo, "format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject");
      if (!m) throw new AppError("The email you're answering isn't there any more.");
      const subject = header(m, "subject");
      const raw = toMime({ ...mail, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}` }, { messageId: header(m, "message-id"), references: header(m, "references") });
      await call("google", access, `${MAIL}/messages/send`, { method: "POST", json: { threadId: m.threadId, raw: Buffer.from(raw).toString("base64url") } });
    },
    async appointments(from, to) {
      const got = (await get(`${CALENDAR}?${new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "100" })}`)) as { items?: { summary?: string; location?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string }; attendees?: { email: string; self?: boolean }[] }[] } | null;
      return (got?.items ?? []).map((e) => ({ title: e.summary ?? "(no title)", start: new Date(e.start?.dateTime ?? `${e.start?.date}T00:00:00Z`), end: new Date(e.end?.dateTime ?? `${e.end?.date}T00:00:00Z`), allDay: !!e.start?.date, where: e.location, with: e.attendees?.filter((a) => !a.self).map((a) => a.email) }));
    },
    async addAppointment(a) {
      const when = (d: Date, last = false) => (a.allDay ? { date: last ? addDays(londonDay(a.start), 1) : londonDay(d) } : { dateTime: d.toISOString(), timeZone: TZ });
      await call("google", access, `${CALENDAR}?sendUpdates=all`, { method: "POST", json: { summary: a.title, description: a.notes, location: a.where, start: when(a.start), end: when(a.end, true), attendees: a.guests.map((email) => ({ email })) } });
    },
  };
}
