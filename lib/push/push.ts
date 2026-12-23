import { prisma } from "@/lib/db";
import { isUkMobile, ukNumber } from "@/lib/integrations/phone";
import { placeCall } from "@/lib/integrations/twilio";
import { ensureVoice } from "@/lib/linkbot/number";
import { sendAndKeep, smsSender, stoppedTextsAt, textApplicant, type SmsResult, type Wants } from "@/lib/linkbot/sms";
import { SPENT, spent } from "@/lib/plans/usage";
import { textingHours } from "@/lib/time";
import { absoluteUrl } from "@/lib/url";

import { personByPhone, type Person } from "./people";

// Swarmp Push texting and calling people for the office: Teamline, anyone in
// the Directory or any UK number. Everything that starts a text or a call to one
// person comes through textPerson, callPerson or textPhone, which keep to
// STOP, the hours, UK numbers only and a daily limit.

export const MAX_MESSAGE = 500;

export interface From {
  id: string;
  firstName: string;
}

/** Sign-up is open to anyone and each of these costs money, so there's a ceiling on what one agency sends in a day. */
const dailyLimit = () => Number(process.env.PUSH_PER_DAY) || 50;
const dayAgo = () => new Date(Date.now() - 86_400_000);

const LIMIT = "That's today's limit reached. Try again tomorrow";
const NO_CREDITS = `${SPENT}. An admin can see it in Accounts`;

/** Texts one person in the agency's name. `from` is whoever in the office wrote it, if someone did. Never throws. */
export async function textPerson(agencyId: string, person: Person, message: string, from?: From, wants?: Wants): Promise<SmsResult> {
  const { name: agency } = await prisma.agency.findUniqueOrThrow({ where: { id: agencyId }, select: { name: true } });
  const said = message.trim().slice(0, MAX_MESSAGE);
  if (!said) return { sent: false, reason: "There's nothing to send" };
  if (!person.phone) return { sent: false, reason: `${person.first} has no mobile number` };
  // Swarmp's own confirmations, reminders and safety texts still go when the credits run out: someone is waiting on them.
  if (from && (await spent(agencyId))) return { sent: false, reason: NO_CREDITS };
  if (person.kind === "team") return sendAndKeep(agencyId, { userId: person.id, sentById: from?.id }, person.phone, `${from ? `${from.firstName} at ${agency}` : agency}: ${said}`);
  const signed = said.toLowerCase().includes(agency.toLowerCase()) ? said : `${agency}: ${said}`;
  if (person.kind === "applicant") return textApplicant(agencyId, person.id!, signed, undefined, from?.id, wants);
  if (!isUkMobile(person.phone)) return { sent: false, reason: "That isn't a UK mobile, so it can't be texted" };
  if (await stoppedTextsAt(agencyId, person.phone)) return { sent: false, reason: `${person.name} has opted out of texts` };
  if ((await prisma.smsMessage.count({ where: { agencyId, direction: "OUT", applicantId: null, userId: null, createdAt: { gte: dayAgo() } } })) >= dailyLimit()) return { sent: false, reason: LIMIT };
  const before = await prisma.smsMessage.findFirst({ where: { agencyId, phone: person.phone }, select: { id: true } });
  return sendAndKeep(agencyId, { sentById: from?.id }, person.phone, before ? signed : `${signed} Text STOP to opt out.`, undefined, wants);
}

/** Texts whoever has this number. For other parts of Tenurage: a contractor, a tenant, a landlord. */
export async function textPhone(agencyId: string, phone: string, message: string, opts: { name?: string; from?: From } = {}): Promise<SmsResult> {
  const person = await personByPhone(agencyId, phone, opts.name);
  return person ? textPerson(agencyId, person, message, opts.from) : { sent: false, reason: "That phone number doesn't look right" };
}

export type CallResult = { ok: true; callId: string } | { ok: false; reason: string };

export const callPath = (callId: string, step: string) => `/api/webhooks/twilio/call/${callId}/${step}`;

/** Rings one person to read them a message and take their answer (call.ts). Never throws. */
export async function callPerson(agencyId: string, person: Person, message: string, from?: From, opts: { textIfMissed?: boolean } = {}): Promise<CallResult> {
  const no = (reason: string): CallResult => ({ ok: false, reason });
  const said = message.trim().slice(0, MAX_MESSAGE);
  if (!said) return no("There's nothing to say");
  if (!person.phone) return no(`${person.first} has no phone number`);
  const phone = ukNumber(person.phone);
  if (!phone) return no("Swarmp Push can only ring ordinary UK numbers");
  if (person.kind !== "team") {
    if (!textingHours()) return no("Swarmp Push only rings people between 8am and 8pm");
    if (await stoppedTextsAt(agencyId, phone)) return no(`${person.name} has asked not to be contacted`);
  }
  try {
    const sender = await smsSender(agencyId);
    if (sender?.demo) return no("This is a demo, so nobody is rung");
    if (!sender?.from.startsWith("+")) return no("Calling is off or isn't set up");
    if (await spent(agencyId)) return no(NO_CREDITS);
    if (await prisma.pushCall.findFirst({ where: { agencyId, phone, status: "CALLING", createdAt: { gte: new Date(Date.now() - 2 * 60_000) } }, select: { id: true } })) return no(`${person.name} is already being rung`);
    if ((await prisma.pushCall.count({ where: { agencyId, createdAt: { gte: dayAgo() } } })) >= dailyLimit()) return no(LIMIT);
    const call = await prisma.pushCall.create({
      data: { agencyId, applicantId: person.kind === "applicant" ? person.id : null, userId: person.kind === "team" ? person.id : null, name: person.first, phone, message: said, sentById: from?.id, textIfMissed: !!opts.textIfMissed },
    });
    try {
      if (!sender.shared) await ensureVoice(agencyId).catch((error) => console.error("voice webhook not set", error));
      const { sid } = await placeCall(sender.secrets, sender.from, phone, { url: await absoluteUrl(callPath(call.id, "answer")), statusUrl: await absoluteUrl(callPath(call.id, "status")) });
      await prisma.pushCall.update({ where: { id: call.id }, data: { providerId: sid } });
      return { ok: true, callId: call.id };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "The phone network didn't accept the call";
      await prisma.pushCall.update({ where: { id: call.id }, data: { status: "FAILED", error: reason, endedAt: new Date() } });
      console.error(JSON.stringify({ event: "push_call_failed", agencyId, reason }));
      return no("The phone network didn't accept the call");
    }
  } catch (error) {
    console.error("push call failed", error);
    return no("Something went wrong placing the call");
  }
}
