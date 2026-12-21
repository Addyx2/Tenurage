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
}): Promise<EmailResult> {
  if (!RESEND_KEY) return { delivered: false };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ from: EMAIL_FROM, to: input.to, subject: input.subject, text: input.text }),
    });
    if (!res.ok) console.error(JSON.stringify({ event: "email_failed", status: res.status }));
    return { delivered: res.ok };
  } catch {
    return { delivered: false };
  }
}