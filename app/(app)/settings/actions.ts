"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { hashPassword, requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { INVITE_HOURS, resetLink } from "@/lib/reset";
import { memberSchema } from "@/lib/validation";

export async function saveAgencyAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (name.length < 2) redirect("/settings?error=" + encodeURIComponent("Enter the agency's name."));
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 120) || null;
  const phone = String(form.get("phone") ?? "").trim().slice(0, 30) || null;
  await prisma.agency.update({ where: { id: user.agencyId }, data: { name, email, phone } });
  await recordAudit(user, { action: "agency.update", summary: "Changed agency details" });
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

export interface AddMemberState {
  error?: string;
  added?: { email: string; link: string; emailed: boolean };
}

/** Adds someone, with a link for them to choose their own password: emailed if email is set up, and shown to the admin to pass on. */
export async function addMemberAction(_prev: AddMemberState, form: FormData): Promise<AddMemberState> {
  const user = await requireAdmin();
  const parsed = memberSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details" };
  if (await prisma.user.findUnique({ where: { email: parsed.data.email } })) return { error: "Someone already has an account with that email." };
  const member = await prisma.user.create({ data: { ...parsed.data, agencyId: user.agencyId, passwordHash: await hashPassword(randomBytes(32).toString("base64url")) } });
  await recordAudit(user, { action: "team.add", summary: `Added ${member.email} as ${member.role.toLowerCase()}`, targetType: "user", targetId: member.id });
  revalidatePath("/settings");
  const link = await resetLink(member, INVITE_HOURS);
  const { delivered } = await sendEmail({ to: member.email, subject: `Join ${user.agency.name} on Tenurage`, text: `Hello ${member.firstName},\n\n${user.firstName} ${user.lastName} has added you to ${user.agency.name} on Tenurage. Choose your password here within 3 days:\n\n${link}` });
  return { added: { email: member.email, link, emailed: delivered } };
}

export interface MemberLinkState {
  error?: string;
  link?: string;
  emailed?: boolean;
}

/** A link for a team member who can't get in to choose a new password. Their old one works until they use it. */
export async function memberLinkAction(_prev: MemberLinkState, form: FormData): Promise<MemberLinkState> {
  const user = await requireAdmin();
  const member = await prisma.user.findFirst({ where: { id: String(form.get("recordId") ?? ""), agencyId: user.agencyId, deactivatedAt: null } });
  if (!member) return { error: "They can't sign in at the moment." };
  const link = await resetLink(member, INVITE_HOURS);
  const { delivered } = await sendEmail({ to: member.email, subject: "Choose a new Tenurage password", text: `Hello ${member.firstName},\n\n${user.firstName} ${user.lastName} has sent you a link to choose a new Tenurage password. It works once, for 3 days:\n\n${link}` });
  await recordAudit(user, { action: "team.reset_link", summary: `Made a password link for ${member.email}`, targetType: "user", targetId: member.id });
  return { link, emailed: delivered };
}

export async function updateMemberAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const id = String(form.get("recordId") ?? "");
  const op = String(form.get("op") ?? "");
  const member = await prisma.user.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!member) redirect("/settings");
  if (member.id === user.id) redirect("/settings?error=" + encodeURIComponent("You can't change your own access. Ask another admin."));
  if (op === "deactivate") await prisma.user.update({ where: { id }, data: { deactivatedAt: new Date(), sessionVersion: { increment: 1 } } });
  else if (op === "reactivate") await prisma.user.update({ where: { id }, data: { deactivatedAt: null } });
  else if (op === "ADMIN" || op === "NEGOTIATOR") await prisma.user.update({ where: { id }, data: { role: op, sessionVersion: { increment: 1 } } });
  else redirect("/settings");
  await recordAudit(user, { action: "team.update", summary: `${op === "deactivate" ? "Deactivated" : op === "reactivate" ? "Reactivated" : `Made ${op.toLowerCase()}`} ${member.email}`, targetType: "user", targetId: id });
  revalidatePath("/settings");
  redirect("/settings");
}
