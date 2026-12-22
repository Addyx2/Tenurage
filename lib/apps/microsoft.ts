import { addDays, londonDay } from "@/lib/time";

import { call } from "./oauth";
import { AppError, type AppClient, type MailLine } from "./types";

const ME = "https://graph.microsoft.com/v1.0/me";
type Address = { emailAddress?: { name?: string; address?: string } };
interface Message {
  id: string;
  subject?: string;
  from?: Address;
  toRecipients?: Address[];
  receivedDateTime?: string;
  bodyPreview?: string;
  body?: { content?: string };
  hasAttachments?: boolean;
  attachments?: { name?: string }[];
}

const who = (a: Address | undefined) => (a?.emailAddress ? `${a.emailAddress.name ?? ""} <${a.emailAddress.address ?? ""}>`.trim() : "");
const line = (m: Message): MailLine => ({ mailId: m.id, from: who(m.from), subject: m.subject ?? "", when: m.receivedDateTime ?? "", preview: m.bodyPreview ?? "" });
const people = (all: string[]) => all.map((address) => ({ emailAddress: { address } }));
const utc = (d: Date) => ({ dateTime: d.toISOString().slice(0, 19), timeZone: "UTC" });
const PLAIN = { Prefer: 'outlook.body-content-type="text"' };

export function microsoft(access: string): AppClient {
  return {
    async findMail(query, take) {
      const search: Record<string, string> = query.trim() ? { $search: `"${query.replace(/["\\]/g, " ")}"` } : { $orderby: "receivedDateTime desc" };
      const got = (await call("microsoft", access, `${ME}/messages?${new URLSearchParams({ $top: String(take), $select: "id,subject,from,receivedDateTime,bodyPreview", ...search })}`)) as { value?: Message[] } | null;
      return (got?.value ?? []).map(line);
    },
    async readMail(id) {
      const m = (await call("microsoft", access, `${ME}/messages/${encodeURIComponent(id)}?${new URLSearchParams({ $select: "id,subject,from,toRecipients,receivedDateTime,bodyPreview,body,hasAttachments", $expand: "attachments($select=name)" })}`, { headers: PLAIN })) as unknown as Message | null;
      return m && { ...line(m), to: (m.toRecipients ?? []).map(who).join(", "), body: m.body?.content ?? "", attachments: (m.attachments ?? []).flatMap((a) => a.name ?? []) };
    },
    async sendMail(mail) {
      const attachments = mail.files.map((f) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: f.name, contentType: f.type, contentBytes: Buffer.from(f.bytes).toString("base64") }));
      const to = { toRecipients: people(mail.to), ccRecipients: people(mail.cc), ...(attachments.length ? { attachments } : {}) };
      const sent = mail.replyTo
        ? await call("microsoft", access, `${ME}/messages/${encodeURIComponent(mail.replyTo)}/reply`, { method: "POST", json: { message: to, comment: mail.body } })
        : await call("microsoft", access, `${ME}/sendMail`, { method: "POST", json: { message: { subject: mail.subject, body: { contentType: "Text", content: mail.body }, ...to }, saveToSentItems: true } });
      if (!sent) throw new AppError("The email you're answering isn't there any more.");
    },
    async appointments(from, to) {
      const got = (await call("microsoft", access, `${ME}/calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $orderby: "start/dateTime", $top: "100", $select: "subject,start,end,isAllDay,location,attendees" })}`, { headers: { Prefer: 'outlook.timezone="UTC"' } })) as { value?: { subject?: string; isAllDay?: boolean; start: { dateTime: string }; end: { dateTime: string }; location?: { displayName?: string }; attendees?: Address[] }[] } | null;
      const read = (t: string) => new Date(`${t.slice(0, 19)}Z`);
      return (got?.value ?? []).map((e) => ({ title: e.subject || "(no title)", start: read(e.start.dateTime), end: read(e.end.dateTime), allDay: e.isAllDay, where: e.location?.displayName || undefined, with: e.attendees?.flatMap((a) => a.emailAddress?.address ?? []) }));
    },
    async addAppointment(a) {
      const day = londonDay(a.start);
      const when = a.allDay ? { isAllDay: true, start: { dateTime: `${day}T00:00:00`, timeZone: "UTC" }, end: { dateTime: `${addDays(day, 1)}T00:00:00`, timeZone: "UTC" } } : { start: utc(a.start), end: utc(a.end) };
      await call("microsoft", access, `${ME}/events`, { method: "POST", json: { subject: a.title, body: { contentType: "Text", content: a.notes ?? "" }, ...(a.where ? { location: { displayName: a.where } } : {}), attendees: people(a.guests).map((p) => ({ ...p, type: "required" })), ...when } });
    },
  };
}
