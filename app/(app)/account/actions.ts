"use server";

import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { hashPassword, requireUser, setSessionCookie, verifyPassword } from "@/lib/auth";
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { newPassword } from "@/lib/validation";

export interface AccountState {
  error?: string;
  saved?: string;
}

export async function saveNameAction(_prev: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireUser();
  const firstName = String(form.get("firstName") ?? "").trim().slice(0, 60);
  const lastName = String(form.get("lastName") ?? "").trim().slice(0, 60);
  if (!firstName || !lastName) return { error: "Enter your first and last name." };
  await prisma.user.update({ where: { id: user.id }, data: { firstName, lastName } });
  revalidatePath("/", "layout");
  return { saved: "Saved." };
}

export async function changePasswordAction(_prev: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireUser();
  const parsed = newPassword.safeParse(form.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose a password" };
  // The same limit as signing in, so a borrowed screen can't be used to guess it.
  if (user.lockedUntil && user.lockedUntil > new Date()) return { error: "Too many failed attempts. Try again in a few minutes." };
  if (!(await verifyPassword(String(form.get("current") ?? ""), user.passwordHash))) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null } });
    return { error: "That isn't your current password." };
  }
  const updated = await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data), sessionVersion: { increment: 1 }, failedLoginCount: 0 } });
  await recordAudit(user, { action: "auth.password", summary: "Changed their password" });
  await setSessionCookie(updated);
  return { saved: "Password changed. Your other devices are signed out." };
}
