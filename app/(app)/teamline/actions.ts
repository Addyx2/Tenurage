"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { NOT_IN_DEMO } from "@/lib/demo/is";
import { sendEmail } from "@/lib/email";
import { formValues } from "@/lib/form-state";
import { INVITE_HOURS, resetLink } from "@/lib/reset";
import { addMember, setAccess } from "@/lib/team";

export interface AddMemberState {
  error?: string;
  added?: { email: string; link: string; emailed: boolean };
}

/** Adds someone, with a link for them to choose their own password: emailed if email is set up, and shown to the admin to pass on. */
export async function addMemberAction(_prev: AddMemberState, form: FormData): Promise<AddMemberState> {
  const user = await requireAdmin();
  const r = await addMember(user, formValues(form));
  if (!r.ok) return { error: r.error };
  revalidatePath("/teamline");
  return { added: { email: r.email, link: r.link, emailed: r.emailed } };
}

export interface MemberLinkState {
  error?: string;
  link?: string;
  emailed?: boolean;
}

/** A link for a team member who can't get in to choose a new password. Their old one works until they use it. */
export async function memberLinkAction(_prev: MemberLinkState, form: FormData): Promise<MemberLinkState> {
  const user = await requireAdmin();
  if (user.agency.demoForId) return { error: NOT_IN_DEMO };
  const member = await prisma.user.findFirst({ where: { id: String(form.get("recordId") ?? ""), agencyId: user.agencyId, deactivatedAt: null } });
  if (!member) return { error: "They can't sign in at the moment." };
  const link = await resetLink(member, INVITE_HOURS);
  const { delivered } = await sendEmail({ to: member.email, subject: "Choose a new Tenurage password", text: `Hello ${member.firstName},\n\n${user.firstName} ${user.lastName} has sent you a link to choose a new Tenurage password. It works once, for 3 days:\n\n${link}` });
  await recordAudit(user, { action: "team.reset_link", summary: `Made a password link for ${member.email}`, targetType: "user", targetId: member.id });
  return { link, emailed: delivered };
}

export async function updateMemberAction(form: FormData): Promise<void> {
  const user = await requireAdmin();
  const r = await setAccess(user, String(form.get("recordId") ?? ""), String(form.get("op") ?? ""));
  revalidatePath("/teamline");
  redirect(`/teamline${r.ok ? "" : `?error=${encodeURIComponent(r.error)}`}`);
}
