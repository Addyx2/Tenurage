import type { Agency, PushCall } from "@prisma/client";

import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { displayPhone, toE164, ukNumber } from "@/lib/integrations/phone";
import { ask, dial, pause, redirectTo, say, voice } from "@/lib/integrations/twilio";
import { sendAndKeep, smsSender, stopPhone } from "@/lib/linkbot/sms";
import { pickUp } from "@/lib/reception/auto";
import { emailOffice, receiveEnquiry } from "@/lib/reception/enquiries";
import { absoluteUrl } from "@/lib/url";

import { personByPhone } from "./people";
import { callPath, textPerson } from "./push";

// What Swarmp Push says on a call, step by step. It says who's calling and
// that it's automated, and waits for 1 before reading the message, so a
// message never goes to voicemail or to whoever picked up. Then it takes an
// answer in words, or puts them through to the office. No AI is involved: it
// reads out exactly what the office wrote.

export type Later = (work: () => Promise<unknown>) => void;
type Call = PushCall & { agency: Agency };

export const STEPS = ["answer", "gate", "reply", "through", "status"] as const;
export type Step = (typeof STEPS)[number];

export async function callStep(callId: string, step: Step, fields: Record<string, string>, later: Later): Promise<Response> {
  const call = await prisma.pushCall.findUnique({ where: { id: callId }, include: { agency: true } });
  if (!call) return new Response("Not found", { status: 404 });
  if (step === "answer") return greet(call);
  if (step === "gate") return gate(call, fields.Digits);
  if (step === "reply") return reply(call, fields, later);
  if (step === "through") return through(call, fields.DialCallStatus, later);
  await ended(call, fields.CallStatus ?? "", later);
  return new Response(null, { status: 204 });
}

const url = (call: Call, step: Step) => absoluteUrl(callPath(call.id, step));
const office = (a: Agency) => ukNumber(a.phone);

async function greet(call: Call) {
  const from = !call.userId || !call.sentById ? null : await prisma.user.findUnique({ where: { id: call.sentById }, select: { firstName: true } });
  const words = `Hello. This is an automated call from ${call.agency.name}, with a message${call.name ? ` for ${call.name}` : ""}${from ? ` from ${from.firstName}` : ""}. To hear it, press 1.${call.userId ? "" : " To stop calls and texts from us, press 9."}`;
  const gateUrl = await url(call, "gate");
  return voice(ask(gateUrl, words, { seconds: 6 }), ask(gateUrl, words, { seconds: 6 }), say("Goodbye."));
}

async function gate(call: Call, key: string | undefined) {
  if (key === "9") return stop(call);
  if (key !== "1") return voice(redirectTo(await url(call, "answer")));
  await prisma.pushCall.updateMany({ where: { id: call.id, heardAt: null }, data: { heardAt: new Date(), status: "HEARD" } });
  return read(call);
}

/** The message is outside the question, so a noise in the background can't cut it off. */
async function read(call: Call) {
  const words = `To reply, speak now and we'll pass it on. To hear that again, press 1.${office(call.agency) ? " To speak to the office, press 2." : ""} Or you can hang up.`;
  return voice(say(call.message), pause(), ask(await url(call, "reply"), words, { speech: true, seconds: 8 }), say("Thank you. Goodbye."));
}

async function reply(call: Call, fields: Record<string, string>, later: Later) {
  const phone = office(call.agency);
  const said = fields.SpeechResult?.trim().slice(0, 1000);
  if (!said) {
    if (fields.Digits === "9") return stop(call);
    if (fields.Digits !== "2" || !phone) return read(call);
    await prisma.pushCall.update({ where: { id: call.id }, data: { putThroughAt: new Date() } });
    const from = (await smsSender(call.agencyId))?.from;
    return voice(say("Putting you through."), from ? dial(phone, from, await url(call, "through")) : say("Sorry, that isn't working. Please ring the office."));
  }
  // Twilio asks again when it doesn't hear back in time: the first answer is kept.
  const kept = await prisma.pushCall.updateMany({ where: { id: call.id, reply: null }, data: { reply: said } });
  if (kept.count) later(() => passOn(call, said));
  return voice(say("Thank you. We'll pass that on. Goodbye."));
}

async function through(call: Call, status: string | undefined, later: Later) {
  if (status === "completed") return voice();
  later(() => passOn(call, "Asked to speak to someone, but nobody at the office answered."));
  return voice(say("Sorry, nobody can take your call just now. We'll let them know you asked. Goodbye."));
}

async function stop(call: Call) {
  if (call.userId) return voice(say("Goodbye."));
  await stopPhone(call.agencyId, call.phone);
  return voice(say("You won't get any more calls or texts from us. Goodbye."));
}

/** What they said goes to whoever had them rung if they're in Teamline, and to Reception if they aren't. */
async function passOn(call: Call, said: string) {
  if (call.userId) return tellColleague(call.agencyId, call.userId, call.sentById, said, "on the phone");
  const person = await personByPhone(call.agencyId, call.phone, call.name);
  const name = person?.kind === "other" && !call.name ? "" : (person?.name ?? call.name);
  const e = await receiveEnquiry(call.agencyId, { source: "phone", externalId: call.id, name, phone: call.phone, message: said, ...(person?.kind === "applicant" ? { applicantId: person.id } : {}) });
  await pickUp(call.agencyId, e.id, (work) => void work(), false);
  await emailOffice(call.agencyId, `Answer from ${name || displayPhone(call.phone)}`, `Swarmp Push rang ${name || displayPhone(call.phone)} to say:\n\n"${call.message}"\n\nThey answered:\n\n"${said}"\n\nIt's waiting in Reception in Tenurage.`);
}

/** Gives one colleague's answer to the one who asked: by text, or by email if they've no mobile here. */
export async function tellColleague(agencyId: string, fromUserId: string, toUserId: string | null, said: string, how: "on the phone" | "by text"): Promise<string | null> {
  const [who, to] = await Promise.all([
    prisma.user.findFirst({ where: { id: fromUserId, agencyId } }),
    toUserId ? prisma.user.findFirst({ where: { id: toUserId, agencyId, deactivatedAt: null } }) : null,
  ]);
  if (!who || !to) return null;
  // Not marked as from a person, so an answer to it isn't passed back again: two auto-replies can't text each other forever.
  const texted = to.mobile ? await sendAndKeep(agencyId, { userId: to.id }, to.mobile, `${who.firstName} answered ${how}: "${said.slice(0, 400)}"`) : { sent: false };
  if (!texted.sent) await sendEmail({ to: to.email, subject: `${who.firstName} answered you`, text: `${who.firstName} ${who.lastName} answered ${how}:\n\n"${said}"\n\nIt's in Tenurage, in Swarmp Push.` });
  return to.firstName;
}

/** Twilio says how the call ended. Only the first word on it counts. */
async function ended(call: Call, status: string, later: Later) {
  const outcome = { completed: "UNHEARD", busy: "NO_ANSWER", "no-answer": "NO_ANSWER", failed: "FAILED", canceled: "FAILED" }[status];
  if (!outcome) return;
  await prisma.pushCall.updateMany({ where: { id: call.id, endedAt: null }, data: { endedAt: new Date() } });
  const missed = await prisma.pushCall.updateMany({ where: { id: call.id, status: "CALLING" }, data: { status: outcome } });
  if (!missed.count || !call.textIfMissed) return;
  later(async () => {
    const claimed = await prisma.pushCall.updateMany({ where: { id: call.id, textedAt: null, heardAt: null }, data: { textedAt: new Date() } });
    const person = claimed.count ? await personByPhone(call.agencyId, call.phone, call.name) : null;
    if (!person) return;
    const from = call.sentById ? await prisma.user.findUnique({ where: { id: call.sentById }, select: { id: true, firstName: true } }) : null;
    const r = await textPerson(call.agencyId, person, call.message, from ?? undefined);
    if (!r.sent) await prisma.pushCall.update({ where: { id: call.id }, data: { textedAt: null, error: `Not texted either: ${r.reason}` } });
  });
}

/**
 * Someone rings a Swarmp Push number, usually because they missed its call:
 * they hear the message they missed, or are put through to the office.
 */
export async function incomingCall(agencyId: string | null, to: string, fields: Record<string, string>, selfPath: string): Promise<Response> {
  if (fields.DialCallStatus) return fields.DialCallStatus === "completed" ? voice() : voice(say("Sorry, nobody can take your call just now. Please send a text to this number instead. Goodbye."));
  const agency = agencyId ? await prisma.agency.findUnique({ where: { id: agencyId } }) : null;
  if (!agency) return voice(say("Sorry, this number can't take calls. Goodbye."));
  const missed = await prisma.pushCall.findFirst({
    where: { agencyId: agency.id, phone: toE164(fields.From) ?? fields.From, heardAt: null, textedAt: null, status: { in: ["NO_ANSWER", "UNHEARD"] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (missed) return voice(redirectTo(await absoluteUrl(callPath(missed.id, "answer"))));
  const phone = office(agency);
  if (!phone || phone === toE164(to)) return voice(say(`Thank you for calling ${agency.name}. Please send a text to this number, and someone will get back to you. Goodbye.`));
  return voice(say(`Thank you for calling ${agency.name}. Putting you through to the office.`), dial(phone, to, await absoluteUrl(selfPath)));
}

/** The agency behind a call to the shared number: whichever last rang or texted that person. */
export async function agencyLastInTouch(from: string): Promise<string | null> {
  const phone = toE164(from) ?? from;
  const [call, text] = await Promise.all([
    prisma.pushCall.findFirst({ where: { phone }, orderBy: { createdAt: "desc" }, select: { agencyId: true, createdAt: true } }),
    prisma.smsMessage.findFirst({ where: { phone, direction: "OUT" }, orderBy: { createdAt: "desc" }, select: { agencyId: true, createdAt: true } }),
  ]);
  return (call && (!text || call.createdAt > text.createdAt) ? call : text)?.agencyId ?? null;
}
