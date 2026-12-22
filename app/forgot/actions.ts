"use server";

import { after } from "next/server";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { FORGOT_HOURS, resetLink } from "@/lib/reset";

export interface ForgotState {
  error?: string;
  sent?: string;
}

/** Emails a link if there's an account. Says the same thing, just as quickly, when there isn't. */
export async function forgotAction(_prev: ForgotState, form: FormData): Promise<ForgotState> {
  const parsed = z.string().trim().toLowerCase().email().safeParse(form.get("email"));
  if (!parsed.success) return { error: "Enter a valid email" };
  const email = parsed.data;
  after(async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.deactivatedAt) return;
    const recent = await prisma.auditEvent.count({ where: { agencyId: user.agencyId, actorId: user.id, action: "auth.reset_sent", createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= 3) return;
    const link = await resetLink(user, FORGOT_HOURS);
    const { delivered } = await sendEmail({ to: user.email, subject: "Choose a new Tenurage password", text: `Hello ${user.firstName},\n\nChoose a new password for Tenurage here. The link works once, for the next hour:\n\n${link}\n\nIf you didn't ask for this, ignore this email and your password stays as it is.` });
    if (delivered) await recordAudit(user, { action: "auth.reset_sent", summary: "Asked for a link to choose a new password" });
  });
  return { sent: email };
}
