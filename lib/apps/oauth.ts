import { createHash, randomBytes } from "node:crypto";

import { AppError, type AppProvider } from "./types";

// Signing in to Google or Microsoft so Swarmp can use someone's own email and
// calendar. Each needs an app registered with them, and its id and secret.

interface Setup {
  name: string;
  authorise: string;
  token: string;
  id?: string;
  secret?: string;
  scopes: string[];
  /** The permission that lets it read mail. Without it, Swarmp only sends. */
  readMail: string;
  extra: Record<string, string>;
}

export function setupOf(provider: AppProvider): Setup {
  if (provider === "google") {
    const readMail = "https://www.googleapis.com/auth/gmail.readonly";
    return {
      name: "Google",
      authorise: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      id: process.env.GOOGLE_CLIENT_ID,
      secret: process.env.GOOGLE_CLIENT_SECRET,
      // Google wants a yearly security assessment before an app may read people's mail, so that waits for GOOGLE_READ_MAIL.
      scopes: ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/calendar.events", ...(process.env.GOOGLE_READ_MAIL === "1" ? [readMail] : [])],
      readMail,
      extra: { access_type: "offline", prompt: "consent" },
    };
  }
  return {
    name: "Microsoft",
    authorise: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    id: process.env.MICROSOFT_CLIENT_ID,
    secret: process.env.MICROSOFT_CLIENT_SECRET,
    scopes: ["openid", "email", "offline_access", "User.Read", "Mail.Send", "Mail.Read", "Calendars.ReadWrite"],
    readMail: "Mail.Read",
    extra: { prompt: "select_account" },
  };
}

export const appReady = (provider: AppProvider) => Boolean(setupOf(provider).id && setupOf(provider).secret);

/** Tests point this at a stand-in for Google and Microsoft. */
export const at = (url: string) => (process.env.APPS_API_URL ? `${process.env.APPS_API_URL}/${url.replace(/^https:\/\//, "")}` : url);

export interface Pending {
  provider: AppProvider;
  userId: string;
  state: string;
  verifier: string;
  back: string;
  until: number;
}

export function startSignIn(provider: AppProvider, userId: string, redirect: string): { url: string; pending: Pending } {
  const s = setupOf(provider);
  const pending: Pending = { provider, userId, state: randomBytes(24).toString("base64url"), verifier: randomBytes(48).toString("base64url"), back: redirect, until: Date.now() + 10 * 60_000 };
  const url = new URL(s.authorise);
  url.search = new URLSearchParams({ client_id: s.id!, redirect_uri: redirect, response_type: "code", scope: s.scopes.join(" "), state: pending.state, code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"), code_challenge_method: "S256", ...s.extra }).toString();
  return { url: url.toString(), pending };
}

export interface Tokens {
  access: string;
  refresh: string;
  until: number;
  scopes: string[];
}

async function ask(provider: AppProvider, body: Record<string, string>): Promise<Tokens> {
  const s = setupOf(provider);
  const res = await fetch(at(s.token), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: s.id ?? "", client_secret: s.secret ?? "", ...body }), signal: AbortSignal.timeout(15_000) });
  const got = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!res.ok || !got.access_token) {
    console.error(JSON.stringify({ event: "app_sign_in_failed", provider, status: res.status, error: got.error }));
    // invalid_grant: they took the permission away, changed their password or it lapsed.
    throw new AppError(got.error === "invalid_grant" ? `${s.name} needs you to connect again.` : `${s.name} didn't answer properly. Try again shortly.`, got.error === "invalid_grant");
  }
  return { access: got.access_token, refresh: got.refresh_token ?? body.refresh_token ?? "", until: Date.now() + (got.expires_in ?? 3600) * 1000, scopes: (got.scope ?? "").split(" ").filter(Boolean) };
}

export const finishSignIn = (p: Pending, code: string) => ask(p.provider, { grant_type: "authorization_code", code, redirect_uri: p.back, code_verifier: p.verifier });
export const renew = (provider: AppProvider, refresh: string) => ask(provider, { grant_type: "refresh_token", refresh_token: refresh });

/** A signed-in request to Google or Microsoft. */
export async function call(provider: AppProvider, access: string, url: string, init: { method?: string; json?: unknown; headers?: Record<string, string> } = {}): Promise<Record<string, unknown> | null> {
  const name = setupOf(provider).name;
  const res = await fetch(at(url), {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${access}`, ...(init.json ? { "Content-Type": "application/json" } : {}), ...init.headers },
    body: init.json ? JSON.stringify(init.json) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    console.error(JSON.stringify({ event: "app_call_failed", provider, status: res.status, path: new URL(url).pathname.slice(0, 80), error: (await res.text().catch(() => "")).slice(0, 300) }));
    if (res.status === 401) throw new AppError(`${name} needs you to connect again.`, true);
    if (res.status === 403) throw new AppError(`${name} says this account isn't allowed to do that. Connect it again and allow everything it asks for.`);
    throw new AppError(res.status === 429 ? `${name} is busy. Try again in a minute.` : `${name} didn't accept that.`);
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}
