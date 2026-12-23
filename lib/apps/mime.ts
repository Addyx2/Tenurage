import { randomBytes } from "node:crypto";

import type { NewMail } from "./types";

// An email as Gmail takes it: the message exactly as it travels.

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
/** Anything beyond plain letters is coded, so names and £ arrive as written. Long ones go in pieces, as the standard asks. */
const header = (s: string) => {
  const text = oneLine(s);
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const pieces: string[] = [];
  for (const ch of text) {
    const last = pieces.at(-1);
    if (last !== undefined && Buffer.byteLength(last + ch) <= 42) pieces[pieces.length - 1] = last + ch;
    else pieces.push(ch);
  }
  return pieces.map((p) => `=?UTF-8?B?${Buffer.from(p).toString("base64")}?=`).join("\r\n ");
};
const lines76 = (b: Buffer) => b.toString("base64").replace(/.{76}/g, "$&\r\n");

export function toMime(mail: NewMail, reply?: { messageId: string; references: string }): string {
  const text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", lines76(Buffer.from(mail.body.replace(/\r?\n/g, "\r\n")))].join("\r\n");
  const boundary = `tenurage-${randomBytes(12).toString("hex")}`;
  const parts = mail.files.map((f) => [`--${boundary}`, `Content-Type: ${oneLine(f.type)}`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(oneLine(f.name))}`, "", lines76(Buffer.from(f.bytes))].join("\r\n"));
  return [
    `To: ${mail.to.map(oneLine).join(", ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(oneLine).join(", ")}`] : []),
    `Subject: ${header(mail.subject)}`,
    ...(reply?.messageId ? [`In-Reply-To: ${oneLine(reply.messageId)}`, `References: ${oneLine(`${reply.references} ${reply.messageId}`)}`] : []),
    "MIME-Version: 1.0",
    ...(parts.length ? [`Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, text, ...parts, `--${boundary}--`] : [text]),
  ].join("\r\n");
}

/** The words in a web page, for emails that only come as one. */
export const htmlText = (html: string) =>
  html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&pound;/g, "£").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ").replace(/\s*\n\s*\n\s*/g, "\n\n")
    .trim();
