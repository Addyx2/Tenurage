"use server";

import { redirect } from "next/navigation";

import { requireAdmin, requireUser, setSessionCookie } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { openDemo, restartDemo } from "@/lib/demo";

/** Whoever is signed in as themselves, whether they press this from their own agency or from inside their demo. */
async function owner() {
  const user = await requireAdmin();
  return user.agency.demoForId ? prisma.user.findUniqueOrThrow({ where: { id: user.agency.demoForId } }) : user;
}

export async function openDemoAction(): Promise<void> {
  await setSessionCookie(await openDemo(await owner()));
  redirect("/today");
}

export async function restartDemoAction(): Promise<void> {
  await setSessionCookie(await restartDemo(await owner()));
  redirect("/today");
}

/** Back to their own agency. Only the demo's owner can be signed in to it (lib/demo). */
export async function leaveDemoAction(): Promise<void> {
  const user = await requireUser();
  if (user.agency.demoForId) await setSessionCookie(await prisma.user.findUniqueOrThrow({ where: { id: user.agency.demoForId }, select: { id: true, sessionVersion: true } }));
  redirect("/today");
}
