"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toE164 } from "@/lib/integrations/phone";
import { OPT_WORD } from "@/lib/linkbot/sms";
import { answersItself, pickUp, pickUpWaiting, startTalking, talk } from "@/lib/reception/auto";
import { claimForDraft, MAX_REPLY, writeDraft } from "@/lib/reception/draft";
import { giveToTeam, pickOf, receiveEnquiry, textReply } from "@/lib/reception/enquiries";
import { closeInbox, enquiryKey, sendEnquiryToInbox } from "@/lib/teamline/inbox";
import { nextTextingTime } from "@/lib/time";

export interface FormState {
  error?: string;
  values?: Record<string, string>;
  attempt?: number;
}

/** So many at a time, so every draft finishes within one request. */
const AT_ONCE = 10;

const newEnquiry = z.object({
  source: z.enum(["phone", "email", "walk_in", "website", "rightmove", "zoopla", "other"]),
  name: z.string().trim().max(120).default(""),
  phone: z.string().trim().max(30).default(""),
  email: z.string().trim().max(120).refine((e) => !e || z.string().email().safeParse(e).success, "That email address doesn't look right").default(""),
  message: z.string().trim().min(1, "Write what they said").max(4000),
});

/** Someone in the office types or pastes an enquiry that came another way. */
export async function addEnquiryAction(prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const fail = (error: string): FormState => ({ error, values: Object.fromEntries([...form].map(([k, v]) => [k, String(v)])), attempt: (prev.attempt ?? 0) + 1 });
  const parsed = newEnquiry.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the details");
  const d = parsed.data;
  if (d.phone && !toE164(d.phone)) return fail("That phone number doesn't look right, e.g. 07700 900123");
  const e = await receiveEnquiry(user.agencyId, d);
  await recordAudit(user, { action: "enquiry.create", summary: "Added an enquiry to Reception", targetType: "enquiry", targetId: e.id });
  await pickUp(user.agencyId, e.id, (work) => after(work));
  redirect(`/reception/${e.id}`);
}

// Forms here call the hidden field enquiryId, not id: a field named "id" hides the
// form's own id from React, which then leaves out which button was pressed.
const back = (id: string, form: FormData, error?: string): never => {
  revalidatePath("/reception");
  const page = form.get("from") === "board" ? "/reception" : `/reception/${id}`;
  redirect(error ? `${page}?error=${encodeURIComponent(error)}` : page);
};

/** Gives one enquiry to Swarmp to answer itself (TALK) or to draft a reply for (AI), or to Teamline and one person there, if chosen. */
export async function routeAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("enquiryId") ?? "");
  const to = String(form.get("to"));
  if (to === "TALK") {
    if (!(await startTalking(user.agencyId, id))) back(id, form, "Swarmp can't text them, or it has already moved on.");
    after(() => talk(id));
  } else if (to === "AI") {
    if (!(await claimForDraft(user.agencyId, id))) back(id, form, "That enquiry has already moved on.");
    after(() => writeDraft(user.agencyId, id));
  } else if (!(await giveToTeam(user.agencyId, id, String(form.get("assigneeId") ?? "") || null, user.id))) back(id, form, "That enquiry has already moved on.");
  await recordAudit(user, { action: "enquiry.route", summary: `Sent an enquiry to ${to === "TALK" ? "Swarmp to answer" : to === "AI" ? "Swarmp for a draft" : "Teamline"}`, targetType: "enquiry", targetId: id });
  back(id, form);
}

/** The Auto-Swarmp switch. On, Swarmp also takes what's waiting. Off, it finishes the conversations it's having and starts no more. */
export async function autoSwarmpAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const on = form.get("auto") === "on";
  const { count } = await prisma.linkbot.updateMany({ where: { agencyId: user.agencyId, reception: on ? "approve" : "auto" }, data: { reception: on ? "auto" : "approve" } });
  if (count) {
    await recordAudit(user, { action: "reception.auto", summary: `Turned Auto-Swarmp ${on ? "on" : "off"} in Reception` });
    if (on) await pickUpWaiting(user.agencyId, (work) => after(work));
  }
  revalidatePath("/reception");
  redirect("/reception");
}

/** Sends the enquiries waiting in Reception where it picked, oldest first. */
export async function followPicksAction(): Promise<void> {
  const user = await requireUser();
  const waiting = await prisma.enquiry.findMany({ where: { agencyId: user.agencyId, status: "NEW" }, orderBy: { createdAt: "asc" }, take: 100 });
  const toAI = waiting.filter((e) => pickOf(e).pick === "AI").slice(0, AT_ONCE);
  const auto = await answersItself(user.agencyId);
  const claimed: string[] = [];
  const talking: string[] = [];
  for (const e of toAI) {
    if (auto && (await startTalking(user.agencyId, e.id, nextTextingTime()))) talking.push(e.id);
    else if (await claimForDraft(user.agencyId, e.id)) claimed.push(e.id);
  }
  let team = 0;
  for (const e of waiting) if (pickOf(e).pick === "TEAM" && (await giveToTeam(user.agencyId, e.id, null, user.id))) team++;
  after(() => Promise.all([...claimed.map((id) => writeDraft(user.agencyId, id)), ...talking.map(talk)]));
  await recordAudit(user, { action: "enquiry.route_all", summary: `Sent ${claimed.length + talking.length} enquiries to the assistant and ${team} to Teamline` });
  revalidatePath("/reception");
  redirect("/reception");
}

export async function sendReplyAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("enquiryId") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, MAX_REPLY);
  if (!body) back(id, form, "Write a reply first.");
  // Kept either way, so a text that doesn't go through isn't typed again.
  await prisma.enquiry.updateMany({ where: { id, agencyId: user.agencyId, status: { not: "DONE" }, NOT: { draftStatus: "DRAFTING" } }, data: { draft: body, draftStatus: "READY" } });
  const r = await textReply(user.agencyId, id, body);
  if (!r.sent) back(id, form, `Not sent: ${r.reason ?? "something went wrong"}.`);
  await recordAudit(user, { action: "enquiry.reply", summary: "Texted a reply to an enquiry", targetType: "enquiry", targetId: id });
  back(id, form);
}

/** Closes an enquiry someone has dealt with, or opens it again with Teamline. */
export async function setDoneAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("enquiryId") ?? "");
  const done = form.get("done") === "1";
  await prisma.enquiry.updateMany({ where: { id, agencyId: user.agencyId, status: done ? { not: "DONE" } : "DONE" }, data: done ? { status: "DONE", doneAt: new Date(), nextAt: null } : { status: "TEAM", doneAt: null, assigneeId: user.id } });
  if (done) await closeInbox(user.agencyId, enquiryKey(id), user.id);
  else {
    const e = await prisma.enquiry.findFirst({ where: { id, agencyId: user.agencyId, status: "TEAM" } });
    if (e) await sendEnquiryToInbox(e, user.id, user.id);
  }
  back(id, form);
}

/** Erases an enquiry, and the texts with that number if they aren't an applicant's. */
export async function deleteEnquiryAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(form.get("enquiryId") ?? "");
  const e = await prisma.enquiry.findFirst({ where: { id, agencyId: user.agencyId } });
  if (e) {
    const others = e.phone ? await prisma.enquiry.count({ where: { agencyId: user.agencyId, phone: e.phone, id: { not: id } } }) : 0;
    // A STOP is kept, so they still aren't texted.
    if (e.phone && !others) await prisma.smsMessage.deleteMany({ where: { agencyId: user.agencyId, phone: e.phone, applicantId: null, userId: null, OR: [{ code: null }, { code: { not: OPT_WORD } }] } });
    if (e.phone && !others) await prisma.pushCall.deleteMany({ where: { agencyId: user.agencyId, phone: e.phone, applicantId: null, userId: null } });
    await prisma.enquiry.delete({ where: { id } });
    await recordAudit(user, { action: "enquiry.delete", summary: "Deleted an enquiry" });
  }
  revalidatePath("/reception");
  redirect("/reception");
}
