import { randomBytes } from "node:crypto";

import { recordAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isDemo, NOT_IN_DEMO } from "@/lib/demo/is";
import { sendEmail } from "@/lib/email";
import { full } from "@/lib/plans/usage";
import { INVITE_HOURS, resetLink } from "@/lib/reset";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";
import { memberSchema } from "@/lib/validation";

// Who's in Teamline and what they may do. Callers check that an admin asked.

/** Adds someone, with a link for them to choose their own password: emailed if email is set up, and given back to pass on. */
export async function addMember(by: Actor, values: Record<string, string>): Promise<{ ok: true; id: string; email: string; link: string; emailed: boolean } | { ok: false; error: string }> {
  const parsed = memberSchema.safeParse(values);
  if (!parsed.success) return wrong(parsed.error.issues[0]?.message ?? "Check the details");
  if (await isDemo(by.agencyId)) return wrong(NOT_IN_DEMO);
  if (await prisma.user.findUnique({ where: { email: parsed.data.email } })) return wrong("Someone already has an account with that email.");
  const no = await full(by.agencyId, "people");
  if (no) return wrong(no);
  const member = await prisma.user.create({ data: { ...parsed.data, agencyId: by.agencyId, passwordHash: await hashPassword(randomBytes(32).toString("base64url")) }, include: { agency: { select: { name: true } } } });
  await recordAudit(by, { action: "team.add", summary: `Added ${member.email} as ${member.role.toLowerCase()}`, targetType: "user", targetId: member.id });
  const link = await resetLink(member, INVITE_HOURS);
  const { delivered } = await sendEmail({ to: member.email, subject: `Join ${member.agency.name} on Tenurage`, text: `Hello ${member.firstName},\n\n${by.firstName} ${by.lastName} has added you to ${member.agency.name} on Tenurage. Choose your password here within 3 days:\n\n${link}` });
  return { ok: true, id: member.id, email: member.email, link, emailed: delivered };
}

export const ACCESS = ["ADMIN", "NEGOTIATOR", "deactivate", "reactivate"] as const;

/** Changes what someone may do, or stops or restores their sign-in. Never your own. */
export async function setAccess(by: Actor, id: string, op: string): Promise<Saved> {
  const member = await prisma.user.findFirst({ where: { id, agencyId: by.agencyId } });
  if (!member) return wrong("They aren't in Teamline.");
  if (member.id === by.id) return wrong("You can't change your own access. Ask another admin.");
  if (op === "deactivate") await prisma.user.update({ where: { id }, data: { deactivatedAt: new Date(), sessionVersion: { increment: 1 } } });
  else if (op === "reactivate") {
    const no = member.deactivatedAt ? await full(by.agencyId, "people") : null;
    if (no) return wrong(no);
    await prisma.user.update({ where: { id }, data: { deactivatedAt: null } });
  } else if (op === "ADMIN" || op === "NEGOTIATOR") await prisma.user.update({ where: { id }, data: { role: op, sessionVersion: { increment: 1 } } });
  else return wrong("Choose what to change.");
  await recordAudit(by, { action: "team.update", summary: `${op === "deactivate" ? "Deactivated" : op === "reactivate" ? "Reactivated" : `Made ${op.toLowerCase()}`} ${member.email}`, targetType: "user", targetId: id });
  return { ok: true, id };
}
