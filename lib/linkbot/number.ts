import { prisma } from "@/lib/db";
import { DEMO_NUMBER, isDemo } from "@/lib/demo/is";
import { buyUkMobile, pointNumber, ukMobileBundle } from "@/lib/integrations/twilio";
import { hasFeature } from "@/lib/plans/usage";
import { absoluteUrl } from "@/lib/url";

import { aultrumTwilio } from "./sms";

// Each agency gets a UK mobile number of its own, bought on
// Aultrum's Twilio account the moment it's created, with replies pointed
// back here. Nobody buys numbers by hand: Tenurage finds Aultrum's approved
// UK mobile regulatory bundle through Twilio's API. Until a number is bought,
// it texts from the shared Swarmp Push number if TWILIO_FROM is set. An admin
// can also get Reception a number, for people getting in touch.

export const linkbotWebhookPath = (id: string) => `/api/webhooks/twilio/linkbot/${id}`;
export const voiceWebhookPath = (id: string) => `/api/webhooks/twilio/voice/${id}`;

const CLAIM_MS = 5 * 60_000;
const BOUGHT = "number-bought:";

/** Swarmp Push's number, or Reception's, which people ring and text to get in touch. */
export type Line = "push" | "reception";
type State = { number?: string; sid?: string; status?: string; error?: string | null };
/** Where each number is kept on the record. */
const kept = (line: Line, s: State) => (line === "push" ? { number: s.number, numberSid: s.sid, numberStatus: s.status, numberError: s.error } : { receptionNumber: s.number, receptionNumberSid: s.sid, receptionNumberStatus: s.status, receptionNumberError: s.error });

export async function provisionNumber(linkbotId: string, line: Line = "push"): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  const bot = await prisma.linkbot.findUnique({ where: { id: linkbotId }, include: { agency: { select: { name: true } } } });
  if (!bot) return { ok: false, error: "Swarmp Push isn't set up" };
  // A demo never buys one.
  if (await isDemo(bot.agencyId)) {
    await prisma.linkbot.update({ where: { id: bot.id }, data: kept(line, { number: DEMO_NUMBER, status: "active", error: null }) });
    return { ok: true, number: DEMO_NUMBER };
  }
  const [sid, number] = line === "push" ? [bot.numberSid, bot.number] : [bot.receptionNumberSid, bot.receptionNumber];
  const secrets = aultrumTwilio();
  // Both numbers share these: Twilio says which one was used.
  const smsUrl = await absoluteUrl(linkbotWebhookPath(bot.id));
  const voiceUrl = await absoluteUrl(voiceWebhookPath(bot.id));
  if (sid && number && secrets) {
    await pointNumber(secrets, sid, smsUrl, voiceUrl).catch(() => undefined);
    return { ok: true, number };
  }
  const save = (s: State) => prisma.linkbot.update({ where: { id: bot.id }, data: kept(line, s) });
  if (!secrets) {
    console.error(JSON.stringify({ event: "linkbot_number_failed", agencyId: bot.agencyId, line, error: "Twilio settings missing" }));
    const error = line === "push" ? "Texting isn't set up on Tenurage yet. Swarmp Push can't text until it is." : "Phone numbers aren't set up on Tenurage yet.";
    await save({ status: "failed", error });
    return { ok: false, error };
  }
  // One buyer at a time: pressing Save twice mustn't buy two numbers. A claim left behind by a crash lapses.
  const lapsed = { updatedAt: { lt: new Date(Date.now() - CLAIM_MS) } };
  const free = line === "push" ? { numberSid: null, OR: [{ numberStatus: { not: "buying" } }, lapsed] } : { receptionNumberSid: null, OR: [{ receptionNumberStatus: { not: "buying" } }, lapsed] };
  const claimed = await prisma.linkbot.updateMany({ where: { id: bot.id, ...free }, data: kept(line, { status: "buying", error: null }) });
  if (!claimed.count) return { ok: false, error: "Its number is being set up. Check again in a moment." };
  try {
    // Sign-up is open to anyone and each number costs money, so there's a ceiling on a day's purchases.
    const today = await prisma.serviceKey.count({ where: { name: { startsWith: BOUGHT }, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (today >= (Number(process.env.LINKBOT_NUMBERS_PER_DAY) || 20)) throw new Error("Daily limit on new numbers reached (LINKBOT_NUMBERS_PER_DAY)");
    const bundle = await ukMobileBundle(secrets);
    if (!bundle) throw new Error("No approved UK mobile regulatory bundle on the account");
    const bought = await buyUkMobile(secrets, { friendlyName: `${line === "push" ? "Swarmp Push" : "Reception"} · ${bot.agency.name}`, smsUrl, voiceUrl, mustRing: line === "reception", ...bundle });
    await markVoiceReady(bought.sid, voiceUrl);
    await prisma.serviceKey.upsert({ where: { name: `${BOUGHT}${bought.sid}` }, create: { name: `${BOUGHT}${bought.sid}`, value: bot.agencyId }, update: {} }).catch(() => undefined);
    await save({ number: bought.number, sid: bought.sid, status: "active", error: null });
    return { ok: true, number: bought.number };
  } catch (e) {
    const raw = e instanceof Error ? e.message : "Twilio didn't sell a number";
    const meanwhile = line === "reception" ? "" : process.env.TWILIO_FROM?.trim() ? " It texts from the shared Swarmp Push number meanwhile." : " It starts texting once it has one.";
    const error = /bundle|regulat|address/i.test(raw)
      ? `Its number is waiting on UK number approval with the phone network.${meanwhile}`
      : `Its number couldn't be set up just now.${meanwhile} Try again later.`;
    await save({ status: "failed", error });
    console.error(JSON.stringify({ event: "linkbot_number_failed", agencyId: bot.agencyId, line, error: raw }));
    return { ok: false, error };
  }
}

/** Agencies still waiting for a number try again by themselves, each at most once an hour. */
export async function retryWaitingNumbers(now = new Date()): Promise<number> {
  if (!aultrumTwilio()) return 0;
  const waiting = await prisma.linkbot.findMany({ where: { enabled: true, numberStatus: { in: ["failed", "buying"] }, updatedAt: { lt: new Date(now.getTime() - 3_600_000) } }, select: { id: true }, take: 20 });
  const reception = await prisma.linkbot.findMany({ where: { receptionNumberStatus: { in: ["failed", "buying"] }, updatedAt: { lt: new Date(now.getTime() - 3_600_000) } }, select: { id: true, agencyId: true }, take: 20 });
  let got = 0;
  for (const b of waiting) if ((await provisionNumber(b.id)).ok) got++;
  // They may have moved to a plan without it since asking.
  for (const b of reception) if ((await hasFeature(b.agencyId, "phone")) && (await provisionNumber(b.id, "reception")).ok) got++;
  return got;
}

const VOICE = "voice-webhook:";
const markVoiceReady = (sid: string, url: string) => prisma.serviceKey.upsert({ where: { name: `${VOICE}${sid}` }, create: { name: `${VOICE}${sid}`, value: url }, update: { value: url } }).catch(() => undefined);

/** Numbers bought before Swarmp Push could call: point calls back to them here too, once. */
export async function ensureVoice(agencyId: string): Promise<void> {
  const bot = await prisma.linkbot.findUnique({ where: { agencyId }, select: { id: true, numberSid: true } });
  const secrets = aultrumTwilio();
  if (!bot?.numberSid || !secrets) return;
  const voiceUrl = await absoluteUrl(voiceWebhookPath(bot.id));
  if ((await prisma.serviceKey.findUnique({ where: { name: `${VOICE}${bot.numberSid}` } }))?.value === voiceUrl) return;
  await pointNumber(secrets, bot.numberSid, await absoluteUrl(linkbotWebhookPath(bot.id)), voiceUrl);
  await markVoiceReady(bot.numberSid, voiceUrl);
}
