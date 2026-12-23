import { DEMO_EMAIL } from "@/lib/demo/is";
import { absoluteUrl } from "@/lib/url";

const RESEND_KEY = process.env.RESEND_API_KEY;
const EMAIL_FROM = process.env.EMAIL_FROM ?? "Tenurage <no-reply@tenurage.com>";

export const emailAvailable = () => Boolean(RESEND_KEY);

export interface EmailResult {
  delivered: boolean;
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  /** The page in Tenurage it's about, linked at the end. */
  href?: string;
}): Promise<EmailResult> {
  // Someone in a demo (lib/demo): there's nobody there.
  if (!RESEND_KEY || input.to.endsWith(DEMO_EMAIL)) return { delivered: false };

  try {
    const text = input.href ? `${input.text}\n\n${await absoluteUrl(input.href)}` : input.text;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ from: EMAIL_FROM, to: input.to, subject: input.subject, text }),
    });
    if (!res.ok) console.error(JSON.stringify({ event: "email_failed", status: res.status }));
    return { delivered: res.ok };
  } catch {
    return { delivered: false };
  }
}