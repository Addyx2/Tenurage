import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { sendSms, setIncomingWebhook, type TwilioSecrets } from "@/lib/integrations/twilio";
import { textCost } from "@/lib/plans/rates";
import { spend } from "@/lib/plans/usage";
import { absoluteUrl } from "@/lib/url";

// How Swarmp Push texts for an agency. Each agency texts from a UK number of its
// own, bought on Aultrum's Twilio account (lib/linkbot/number.ts). Until it
// has one, it texts from the shared Swarmp Push number (TWILIO_FROM) if one is set. An agency
// that hasn't set it up, or with it switched off, texts nobody.

export interface Sender {
  secrets: TwilioSecrets;
  from: string;
  shared: boolean;
}

export interface SmsResult {
  sent: boolean;
  reason?: string;
}

/**
 * Aultrum's Twilio account: TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (the token
 * checks that incoming texts come from Twilio). With TWILIO_API_KEY_SID and
 * TWILIO_API_KEY_SECRET too, requests to Twilio use that API key instead.
 */
export function aultrumTwilio(): TwilioSecrets | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const apiKeySid = process.env.TWILIO_API_KEY_SID?.trim() || undefined;
  const apiKeySecret = process.env.TWILIO_API_KEY_SECRET?.trim() || undefined;
  if (!accountSid || !authToken) return null;
  return apiKeySid && apiKeySecret ? { accountSid, authToken, apiKeySid, apiKeySecret } : { accountSid, authToken };
}

/** The optional shared number (TWILIO_FROM), used only until an agency's own number is bought. */
export function sharedSender(): Sender | null {
  const secrets = aultrumTwilio();
  const from = (process.env.TWILIO_FROM ?? process.env.TWILIO_PHONE_NUMBER)?.trim();
  return secrets && from ? { secrets, from, shared: true } : null;
}

export const SHARED_WEBHOOK_PATH = "/api/webhooks/twilio/shared";
export const SHARED_VOICE_PATH = "/api/webhooks/twilio/voice/shared";
const SHARED_WEBHOOK_KEY = "twilio-shared-webhook";

async function ensureSharedWebhook(sender: Sender) {
  if (!sender.from.startsWith("+")) return;
  const url = await absoluteUrl(SHARED_WEBHOOK_PATH);
  const voiceUrl = await absoluteUrl(SHARED_VOICE_PATH);
  const value = `${sender.from} ${url} ${voiceUrl}`;
  const done = await prisma.serviceKey.findUnique({ where: { name: SHARED_WEBHOOK_KEY } });
  if (done?.value === value) return;
  if (await setIncomingWebhook(sender.secrets, sender.from, url, voiceUrl).catch(() => false)) {
    await prisma.serviceKey.upsert({ where: { name: SHARED_WEBHOOK_KEY }, create: { name: SHARED_WEBHOOK_KEY, value }, update: { value } });
  }
}

export async function smsSender(agencyId: string): Promise<Sender | null> {
  const bot = await prisma.linkbot.findUnique({ where: { agencyId }, select: { enabled: true, number: true, numberStatus: true } });
  if (!bot?.enabled) return null;
  const secrets = aultrumTwilio();
  if (!secrets) return null;
  if (bot.numberStatus === "active" && bot.number) return { secrets, from: bot.number, shared: false };
  const account = sharedSender();
  if (!account) return null;
  await ensureSharedWebhook(account).catch((error) => console.error("shared Twilio webhook not set", error));
  return account;
}

/** Sends a text and keeps it, against an applicant or an office member. Never throws. */
export async function sendAndKeep(agencyId: string, who: { applicantId?: string; userId?: string; sentById?: string }, phone: string, body: string, code?: string): Promise<SmsResult> {
  try {
    const sender = await smsSender(agencyId);
    if (!sender) return { sent: false, reason: "Texting is off or isn't set up" };
    try {
      const { sid } = await sendSms(sender.secrets, sender.from, phone, body);
      await prisma.smsMessage.create({ data: { agencyId, ...who, direction: "OUT", phone, body, code, providerId: sid, status: "SENT" } });
      await spend(agencyId, "texts", textCost(body));
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Twilio didn't accept the message";
      await prisma.smsMessage.create({ data: { agencyId, ...who, direction: "OUT", phone, body, code, status: "FAILED" } });
      console.error(JSON.stringify({ event: "linkbot_sms_failed", agencyId, reason }));
      return { sent: false, reason };
    }
  } catch (error) {
    console.error("linkbot text failed", error);
    return { sent: false, reason: "Something went wrong sending the text" };
  }
}

/** Texts an applicant, unless they've texted STOP or have no mobile. */
export async function textApplicant(agencyId: string, applicantId: string, body: string, code?: string, sentById?: string): Promise<SmsResult> {
  const a = await prisma.applicant.findFirst({ where: { id: applicantId, agencyId }, select: { firstName: true, phone: true, smsOptOutAt: true } });
  if (!a) return { sent: false, reason: "No such applicant" };
  if (a.smsOptOutAt) return { sent: false, reason: `${a.firstName} has opted out of texts` };
  const phone = toE164(a.phone);
  if (!phone) return { sent: false, reason: `${a.firstName} has no mobile number` };
  return sendAndKeep(agencyId, { applicantId, sentById }, phone, body, code);
}

export async function applicantByPhone(agencyId: string, phone: string) {
  const want = toE164(phone) ?? phone;
  // Numbers are stored as +44…, so this is an exact match. The same person twice: the one in touch most recently.
  return prisma.applicant.findFirst({ where: { agencyId, phone: want, status: { not: "ARCHIVED" } }, orderBy: { updatedAt: "desc" } });
}

export async function officeUserByMobile(agencyId: string, phone: string) {
  const want = toE164(phone) ?? phone;
  return prisma.user.findFirst({ where: { agencyId, mobile: want, deactivatedAt: null }, include: { agency: true } });
}

// Not CANCEL or END: someone texting "cancel" about a viewing mustn't silently lose their texts.
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "QUIT", "OPTOUT"]);
const START_WORDS = new Set(["START", "UNSTOP", "SUBSCRIBE", "OPTIN"]);

export function optOutWord(body: string): "stop" | "start" | null {
  const word = body.trim().toUpperCase().replace(/[^A-Z]/g, "");
  return STOP_WORDS.has(word) ? "stop" : START_WORDS.has(word) ? "start" : null;
}

/** When someone last texted STOP to the agency and hasn't texted START since, whether or not they're an applicant. */
export async function stoppedTextsAt(agencyId: string, phone: string): Promise<Date | null> {
  const applicant = await prisma.applicant.findFirst({ where: { agencyId, phone, smsOptOutAt: { not: null } }, select: { smsOptOutAt: true } });
  if (applicant) return applicant.smsOptOutAt;
  const words = await prisma.smsMessage.findMany({ where: { agencyId, phone, applicantId: null, userId: null, direction: "IN", code: OPT_WORD }, orderBy: { createdAt: "desc" }, take: 1, select: { body: true, createdAt: true } });
  return words[0] && optOutWord(words[0].body) === "stop" ? words[0].createdAt : null;
}

/** Someone asked for no more, other than by texting STOP: kept the same way, so nothing texts or calls them until START. */
export async function stopPhone(agencyId: string, phone: string): Promise<void> {
  const known = await prisma.applicant.updateMany({ where: { agencyId, phone }, data: { smsOptOutAt: new Date() } });
  if (!known.count) await prisma.smsMessage.create({ data: { agencyId, direction: "IN", phone, body: "STOP", code: OPT_WORD, status: "RECEIVED" } });
}

/** Marks a STOP or START kept for someone who isn't an applicant, so it's found however many texts follow. */
export const OPT_WORD = "opt";

export interface BookReply {
  yes: boolean;
  /** Null when they just said YES or NO. */
  code: string | null;
  /** "10:20" if they named a time. */
  time: string | null;
}

/** "YES 4821", "yes 4821 10:20", "no 4821", or a bare "yes": a reply to a viewing invitation. */
export function parseBookReply(body: string): BookReply | null {
  const m = body.trim().match(/^(yes|y|no|n)(?:\W+(\d{4}))?(?:\W+(\d{1,2})[:.](\d{2}))?\W*$/i);
  if (!m) return null;
  return { yes: m[1].toLowerCase().startsWith("y"), code: m[2] ?? null, time: m[3] ? `${m[3].padStart(2, "0")}:${m[4]}` : null };
}

/** "4", "4/5", "5 loved it": interest after a viewing, 1 to 5. */
export function parseInterest(body: string): number | null {
  const m = body.trim().match(/^([1-5])(?:\s*\/\s*5)?(?:\b|$)/);
  return m ? Number(m[1]) : null;
}
