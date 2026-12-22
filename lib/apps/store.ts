import type { AppAccount } from "@prisma/client";

import { prisma } from "@/lib/db";
import { seal, unseal } from "@/lib/integrations/crypto";

import { google } from "./google";
import { microsoft } from "./microsoft";
import { at, call, renew, setupOf, type Tokens } from "./oauth";
import { AppError, isAppProvider, type AppClient, type AppProvider } from "./types";

// Whose accounts are connected, and a way in to each. Accounts are the
// person's own: nobody else in the agency can use them or see them.

type Who = { id: string; agencyId: string };
type Held = Pick<Tokens, "access" | "refresh" | "until">;

export const accountsOf = (user: Who) => prisma.appAccount.findMany({ where: { userId: user.id, agencyId: user.agencyId }, orderBy: { provider: "asc" } });
export const canReadMail = (a: Pick<AppAccount, "provider" | "scopes">) => isAppProvider(a.provider) && a.scopes.some((s) => s.toLowerCase().endsWith(setupOf(a.provider as AppProvider).readMail.toLowerCase()));

/** Which address signed in. */
async function emailOf(provider: AppProvider, access: string): Promise<string> {
  const me = provider === "google" ? await call(provider, access, "https://openidconnect.googleapis.com/v1/userinfo") : await call(provider, access, "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName");
  return String(me?.email ?? me?.mail ?? me?.userPrincipalName ?? "").toLowerCase();
}

export async function saveAccount(user: Who, provider: AppProvider, t: Tokens): Promise<string> {
  if (!t.refresh) throw new AppError(`${setupOf(provider).name} didn't let Tenurage stay connected. Try again.`);
  const email = await emailOf(provider, t.access);
  const data = { email, scopes: t.scopes, secrets: seal({ access: t.access, refresh: t.refresh, until: t.until } satisfies Held), status: "CONNECTED" };
  await prisma.appAccount.upsert({ where: { userId_provider: { userId: user.id, provider } }, create: { agencyId: user.agencyId, userId: user.id, provider, ...data }, update: data });
  return email;
}

/** Forgets the account, and tells Google to as well. Microsoft has nothing to tell: its access lapses. */
export async function dropAccount(user: Who, provider: AppProvider): Promise<boolean> {
  const a = await prisma.appAccount.findFirst({ where: { userId: user.id, agencyId: user.agencyId, provider } });
  if (!a) return false;
  await prisma.appAccount.delete({ where: { id: a.id } });
  const held = unseal<Held>(a.secrets);
  if (provider === "google" && held) await fetch(at("https://oauth2.googleapis.com/revoke"), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: held.refresh }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  return true;
}

/** Runs something in the person's account, renewing the sign-in first when it's about to lapse. */
export async function inApp<T>(user: Who, provider: AppProvider, work: (app: AppClient, account: AppAccount) => Promise<T>): Promise<T> {
  const a = await prisma.appAccount.findFirst({ where: { userId: user.id, agencyId: user.agencyId, provider } });
  if (!a) throw new AppError(`${setupOf(provider).name} isn't connected.`);
  const lapse = () => prisma.appAccount.updateMany({ where: { id: a.id }, data: { status: "RECONNECT" } });
  let held = unseal<Held>(a.secrets);
  if (!held) {
    await lapse();
    throw new AppError(`${setupOf(provider).name} needs you to connect again.`, true);
  }
  try {
    if (held.until < Date.now() + 60_000) {
      const t = await renew(provider, held.refresh);
      held = { access: t.access, refresh: t.refresh, until: t.until };
      await prisma.appAccount.updateMany({ where: { id: a.id }, data: { secrets: seal(held), status: "CONNECTED" } });
    }
    return await work(provider === "google" ? google(held.access) : microsoft(held.access), a);
  } catch (error) {
    if (error instanceof AppError && error.reconnect) await lapse();
    throw error;
  }
}
