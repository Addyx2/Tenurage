"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";

import { clientIp, recordAudit } from "@/lib/audit";
import { getSecret, hashPassword, setSessionCookie } from "@/lib/auth";
import { LEGAL_UPDATED, legalReady } from "@/lib/company";
import { prisma } from "@/lib/db";
import { freeForNow, isChoice, PLANS } from "@/lib/plans/plans";
import { signupSchema } from "@/lib/validation";

export interface SignupState {
  error?: string;
  values?: Record<string, string>;
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "agency";

export async function signupAction(_prev: SignupState, form: FormData): Promise<SignupState> {
  const values = Object.fromEntries(["agencyName", "firstName", "lastName", "email"].map((k) => [k, String(form.get(k) ?? "")]));
  const parsed = signupSchema.safeParse({ ...values, password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details", values };
  const d = parsed.data;
  // Throws when sign-in isn't set up: before the agency is made, not after, so the email isn't used up.
  getSecret();
  const ip = await clientIp();
  if (ip && (await prisma.auditEvent.count({ where: { action: "agency.create", ip, createdAt: { gte: new Date(Date.now() - 86_400_000) } } })) >= 5) return { error: "Several agencies have been created from your network today. Try again tomorrow.", values };
  if (await prisma.user.findUnique({ where: { email: d.email } })) return { error: "There's already an account with that email. Sign in instead.", values };
  const base = slugify(d.agencyName);
  let slug = base;
  for (let i = 2; await prisma.agency.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;
  // A choice made on the pricing page. Once Tenurage isn't free, nothing comes with it until they've paid in Billing.
  const wanted = form.get("plan");
  const plan = isChoice(wanted) ? wanted : PLANS.solo.key;
  const passwordHash = await hashPassword(d.password);
  const user = await prisma.$transaction(async (tx) => {
    const agency = await tx.agency.create({ data: { name: d.agencyName, slug, email: d.email, plan } });
    return tx.user.create({ data: { agencyId: agency.id, email: d.email, firstName: d.firstName, lastName: d.lastName, role: "ADMIN", passwordHash, lastLoginAt: new Date() } });
  }).catch((e) => {
    // Pressed twice, or someone took the email a moment ago.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  });
  if (!user) return { error: "There's already an account with that email. Sign in instead.", values };
  await recordAudit(user, { action: "agency.create", summary: `Created ${d.agencyName}`, ...(legalReady ? { metadata: { acceptedTerms: LEGAL_UPDATED } } : {}) });
  await setSessionCookie(user);
  redirect(freeForNow() ? "/today" : "/accounts/billing");
}
