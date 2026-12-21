"use server";

import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { userForResetToken } from "@/lib/reset";
import { newPassword } from "@/lib/validation";

export interface ResetState {
  error?: string;
}

export async function resetAction(_prev: ResetState, form: FormData): Promise<ResetState> {
  const parsed = newPassword.safeParse(form.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose a password" };
  const user = await userForResetToken(String(form.get("token") ?? ""));
  if (!user) return { error: "This link has been used or has run out. Ask for a new one." };
  // The version check makes the link work once even if it's submitted twice together.
  const changed = await prisma.user.updateMany({
    where: { id: user.id, sessionVersion: user.sessionVersion },
    data: { passwordHash: await hashPassword(parsed.data), sessionVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  if (!changed.count) return { error: "This link has been used or has run out. Ask for a new one." };
  await recordAudit(user, { action: "auth.password", summary: "Chose a new password from a link" });
  await setSessionCookie({ id: user.id, sessionVersion: user.sessionVersion + 1 });
  redirect("/today");
}
