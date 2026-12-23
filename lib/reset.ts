import { createHmac, timingSafeEqual } from "node:crypto";

import { getSecret } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { absoluteUrl } from "@/lib/url";

// Links to choose a password: for someone who forgot theirs, and for a new
// team member. Nothing is stored. The signature covers the current password
// hash and session version, so a link stops working once it's been used, the
// password changes another way, or its time is up.

export const FORGOT_HOURS = 1;
export const INVITE_HOURS = 72;

type Person = { id: string; passwordHash: string; sessionVersion: number };

const sign = (u: Person, expires: number) => createHmac("sha256", getSecret()).update(`reset.${u.id}.${expires}.${u.sessionVersion}.${u.passwordHash}`).digest("base64url");

export function resetToken(user: Person, hours: number): string {
  const expires = Date.now() + hours * 3_600_000;
  return `${user.id}.${expires}.${sign(user, expires)}`;
}

export const resetLink = (user: Person, hours: number) => absoluteUrl(`/reset?token=${resetToken(user, hours)}`);

export async function userForResetToken(token: string) {
  const [id, expiresRaw, signature, ...rest] = token.split(".");
  const expires = Number(expiresRaw);
  if (!id || !signature || rest.length || !(expires > Date.now())) return null;
  const user = await prisma.user.findUnique({ where: { id }, include: { agency: { select: { name: true, demoForId: true } } } });
  // Nobody signs in to a demo: its owner opens it.
  if (!user || user.deactivatedAt || user.agency.demoForId) return null;
  const given = Buffer.from(signature);
  const expected = Buffer.from(sign(user, expires));
  return given.length === expected.length && timingSafeEqual(given, expected) ? user : null;
}
