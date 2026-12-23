"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { recordAudit } from "@/lib/audit";
import { requireAdmin, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { DEMO_NUMBER } from "@/lib/demo/is";
import { toE164 } from "@/lib/integrations/phone";
import { startCampaign, stopCampaign } from "@/lib/linkbot/campaign";
import { inboundToLinkbot } from "@/lib/linkbot/inbound";
import { ensureVoice, provisionNumber } from "@/lib/linkbot/number";
import { senderFrom, senderProblem } from "@/lib/linkbot/sender-id";
import { textApplicant } from "@/lib/linkbot/sms";
import { mayMarketTo, NOT_AGREED } from "@/lib/directory/marketing";
import { personByKey, type Person } from "@/lib/push/people";
import { callPerson, MAX_MESSAGE, textPerson } from "@/lib/push/push";
import { safeNextPath } from "@/lib/utils";

export async function saveLinkbotAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const senderId = String(form.get("senderId") ?? "").trim();
  const textAs = form.get("textAs") === "number" ? "number" : "name";
  const wrong = textAs === "name" && senderId ? senderProblem(senderId, user.agency.name) : null;
  if (wrong) redirect(`/push/settings?error=${encodeURIComponent(wrong)}`);
  const data = {
    textAs,
    // Left as it was suggested, it follows the agency's name if that changes.
    ...(textAs === "name" ? { senderId: senderId && senderId !== senderFrom(user.agency.name) ? senderId : null } : {}),
    name: String(form.get("name") ?? "").trim().slice(0, 40) || "Swarmp Push",
    tone: ["friendly", "brief", "formal"].includes(String(form.get("tone"))) ? String(form.get("tone")) : "friendly",
    enabled: form.get("enabled") === "on",
    officeTexts: form.get("officeTexts") === "on",
    ...(["office", "missed", "swarmp"].includes(String(form.get("calls"))) ? { calls: String(form.get("calls")) } : {}),
    waveSize: Math.min(20, Math.max(1, Math.round(Number(form.get("waveSize")) || 5))),
    waveGapMins: Math.min(480, Math.max(5, Math.round(Number(form.get("waveGapMins")) || 30))),
    reminderHours: Math.min(72, Math.max(1, Math.round(Number(form.get("reminderHours")) || 24))),
  };
  const existing = await prisma.linkbot.findUnique({ where: { agencyId: user.agencyId } });
  const bot = await prisma.linkbot.upsert({ where: { agencyId: user.agencyId }, create: { agencyId: user.agencyId, ...data }, update: data });
  await recordAudit(user, { action: existing ? "linkbot.update" : "linkbot.create", summary: `${existing ? "Changed" : "Created"} Swarmp Push "${bot.name}"` });
  if (bot.enabled && bot.numberStatus !== "active") after(() => provisionNumber(bot.id));
  else if (bot.calls !== "office") after(() => ensureVoice(user.agencyId).catch((error) => console.error("voice webhook not set", error)));
  revalidatePath("/push");
  redirect(`/push/settings?saved=${existing ? "1" : "new"}`);
}

export async function retryNumberAction(): Promise<void> {
  const user = await requireAdmin();
  const bot = await prisma.linkbot.findUnique({ where: { agencyId: user.agencyId } });
  if (bot) await provisionNumber(bot.id);
  redirect("/push/settings");
}

export async function setOfficeMobileAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const raw = String(form.get("mobile") ?? "").trim();
  const mobile = raw ? toE164(raw) : null;
  if (raw && !mobile) redirect(`/push/settings?error=${encodeURIComponent(`"${raw}" isn't a mobile number Tenurage can text.`)}`);
  const member = await prisma.user.findFirst({ where: { id: String(form.get("userId") ?? ""), agencyId: user.agencyId } });
  if (!member) redirect("/push/settings");
  if (mobile && (await prisma.user.findFirst({ where: { agencyId: user.agencyId, mobile, id: { not: member.id } } }))) redirect(`/push/settings?error=${encodeURIComponent("That mobile belongs to someone else in your team.")}`);
  await prisma.user.update({ where: { id: member.id }, data: { mobile } });
  await recordAudit(user, { action: "linkbot.mobile", summary: `${mobile ? "Registered" : "Removed"} ${member.firstName} ${member.lastName}'s mobile for texting Swarmp Push` });
  redirect("/push/settings?saved=1");
}

export async function fillViewingsAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const propertyId = String(form.get("propertyId") ?? "");
  const r = await startCampaign(user.agencyId, propertyId, user.id);
  if (r.ok) await recordAudit(user, { action: "linkbot.fill", summary: `Swarmp Push started filling viewings (${r.invited} invited)`, targetType: "property", targetId: propertyId });
  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?${r.ok ? (r.startsAt ? "filling=later" : `filling=${r.invited}`) : `error=${encodeURIComponent(r.error)}`}`);
}

export async function stopFillingAction(form: FormData): Promise<void> {
  const user = await requireUser();
  await stopCampaign(user.agencyId, String(form.get("campaignId") ?? ""));
  revalidatePath("/push");
  redirect(safeNextPath(String(form.get("back") ?? "")) ?? "/push");
}

export async function textApplicantAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const applicantId = String(form.get("applicantId") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, 600);
  let error = "";
  if (!body) error = "Write a message first.";
  else if (form.get("notMarketing") !== "on" && !(await mayMarketTo(user.agencyId, `applicant-${applicantId}`))) error = `Not sent: they ${NOT_AGREED.replace("hasn't", "haven't")}. Tick the box if this isn't marketing.`;
  else {
    const r = await textApplicant(user.agencyId, applicantId, body);
    if (!r.sent) error = r.reason ?? "Not sent.";
    else await recordAudit(user, { action: "linkbot.text", summary: "Texted an applicant from the office", targetType: "applicant", targetId: applicantId });
  }
  // Sent from the applicant's page: go back there.
  const back = safeNextPath(String(form.get("back") ?? "")) ?? `/push/texts/${applicantId}`;
  redirect(`${back}${error ? `?error=${encodeURIComponent(error)}` : "?sent=1"}`);
}

/** The conversation someone was writing in, with what went wrong and their words kept. */
function backTo(form: FormData, result: { sent: "text" | "call" | "reply" } | { error: string }): never {
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const q = new URLSearchParams({ ...(name ? { name } : {}), ...("error" in result ? { error: result.error, draft: String(form.get("body") ?? "").slice(0, MAX_MESSAGE) } : result) });
  redirect(`/push/texts/${encodeURIComponent(String(form.get("person") ?? ""))}?${q}`);
}

const toWhom = (agencyId: string, form: FormData) => personByKey(agencyId, String(form.get("person") ?? ""), String(form.get("name") ?? ""));

/** Why this can't go as it is: they'd have to say it isn't marketing, unless the person has agreed to that. Calls never carry marketing, which needs its own agreement. */
async function marketingStops(agencyId: string, person: Person, form: FormData, call = false): Promise<string | null> {
  if (person.kind === "team" || form.get("notMarketing") === "on" || (!call && (await mayMarketTo(agencyId, person.directory)))) return null;
  return call ? "Swarmp Push doesn't ring people with marketing. Tick the box if this isn't" : `${person.name} ${NOT_AGREED}. Tick the box if this isn't marketing`;
}

/** Texts one person: Teamline, an applicant, a partner or anyone with a UK mobile. */
export async function textPersonAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const person = await toWhom(user.agencyId, form);
  if (!person) redirect("/push/new");
  const stop = await marketingStops(user.agencyId, person, form);
  if (stop) backTo(form, { error: `Not sent: ${stop}.` });
  const r = await textPerson(user.agencyId, person, String(form.get("body") ?? ""), user);
  if (!r.sent) backTo(form, { error: `Not sent: ${r.reason ?? "something went wrong"}.` });
  await recordAudit(user, { action: "push.text", summary: `Texted ${person.kind === "team" ? person.name : person.kind === "applicant" ? "an applicant" : "someone"} from the office`, targetType: person.kind === "team" ? "user" : person.kind, targetId: person.id });
  backTo(form, { sent: "text" });
}

/** In a demo, answers as the other person, as if they'd texted back. */
export async function demoReplyAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const person = await toWhom(user.agencyId, form);
  const body = String(form.get("body") ?? "").trim().slice(0, MAX_MESSAGE);
  const bot = await prisma.linkbot.findUnique({ where: { agencyId: user.agencyId }, select: { id: true } });
  if (!user.agency.demoForId || !person?.phone || !bot) redirect("/push/new");
  if (body) await inboundToLinkbot(bot.id, person.phone, body, null, undefined, DEMO_NUMBER);
  backTo(form, { sent: "reply" });
}

/** Rings one person to read them a message and take their answer. */
export async function callPersonAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const person = await toWhom(user.agencyId, form);
  if (!person) redirect("/push/new");
  const stop = await marketingStops(user.agencyId, person, form, true);
  if (stop) backTo(form, { error: `Not rung: ${stop}.` });
  const r = await callPerson(user.agencyId, person, String(form.get("body") ?? ""), user, { textIfMissed: form.get("textIfMissed") === "on" });
  if (!r.ok) backTo(form, { error: `Not rung: ${r.reason}.` });
  await recordAudit(user, { action: "push.call", summary: `Had Swarmp Push ring ${person.kind === "team" ? person.name : person.kind === "applicant" ? "an applicant" : "someone"}`, targetType: person.kind === "team" ? "user" : person.kind, targetId: person.id });
  backTo(form, { sent: "call" });
}
